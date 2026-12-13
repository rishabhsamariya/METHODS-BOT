const { connectLambda, getStore } = require("@netlify/blobs");

const TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = String(process.env.ADMIN_ID || "");
const API = `https://api.telegram.org/bot${TOKEN}`;

let store;

function isAdmin(id) {
  return String(id) === ADMIN_ID;
}

async function getDB(event) {
  connectLambda(event);

  if (!store) {
    store = getStore("methods-database");
  }

  let db = await store.get("database", { type: "json" });

  if (!db || typeof db !== "object") db = {};

  db.categories ||= {};
  db.methods ||= {};
  db.users ||= {};
  db.pending ||= {};

  return db;
}

async function saveDB(db) {
  await store.setJSON("database", db);
}

async function telegram(method, data) {
  const response = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  const result = await response.json();

  if (!result.ok) {
    console.error("Telegram API:", result.description);
  }

  return result;
}

async function send(chat, text, extra = {}) {
  return telegram("sendMessage", {
    chat_id: chat,
    text,
    protect_content: true,
    ...extra
  });
}

function keyboard(rows) {
  return { inline_keyboard: rows };
}

// MAIN MENU
async function home(chat, user) {
  const db = await getDB(global.currentEvent);

  const categories = Object.values(db.categories);

  const rows = categories.map(c => [{
    text: c.name,
    callback_data: `cat:${c.id}`
  }]);

  if (isAdmin(user)) {
    rows.push([{
      text: "⚙️ Admin Panel",
      callback_data: "admin"
    }]);
  }

  await send(chat, "📚 ALL PAID METHODS\n\nSelect a category:", {
    reply_markup: keyboard(rows)
  });
}

// CATEGORY MENU
async function showCategory(chat, id) {
  const db = await getDB(global.currentEvent);

  const category = db.categories[id];

  if (!category) {
    return send(chat, "Category not found.");
  }

  const methods = Object.values(db.methods)
    .filter(m => m.category === id);

  const rows = methods.map(m => [{
    text: m.title,
    callback_data: `method:${m.id}`
  }]);

  rows.push([{
    text: "⬅️ Back",
    callback_data: "home"
  }]);

  await send(chat, `📂 ${category.name}\n\nSelect a method:`, {
    reply_markup: keyboard(rows)
  });
}

// METHOD SCRIPT
async function showMethod(chat, id) {
  const db = await getDB(global.currentEvent);

  const method = db.methods[id];

  if (!method) {
    return send(chat, "Method not found.");
  }

  await send(chat, `📖 ${method.title}\n\n${method.body}`, {
    reply_markup: keyboard([
      [{
        text: "⬅️ Back",
        callback_data: `cat:${method.category}`
      }],
      [{
        text: "🏠 Home",
        callback_data: "home"
      }]
    ])
  });
}

// ADMIN PANEL
async function adminPanel(chat) {
  await send(chat, "⚙️ ADMIN PANEL\n\nChoose an action:", {
    reply_markup: keyboard([
      [{ text: "➕ Add Category", callback_data: "addcat" }],
      [{ text: "➕ Add Method", callback_data: "addmethod" }],
      [{ text: "🗑 Delete Category", callback_data: "delcats" }],
      [{ text: "🗑 Delete Method", callback_data: "delmethods" }],
      [{ text: "👥 Users List", callback_data: "users" }],
      [{ text: "🏠 Home", callback_data: "home" }]
    ])
  });
}

// CALLBACKS
async function handleCallback(q, event) {
  const chat = q.message.chat.id;
  const user = q.from.id;
  const action = q.data;

  await telegram("answerCallbackQuery", {
    callback_query_id: q.id
  });

  if (action === "home") return home(chat, user);

  if (action.startsWith("cat:")) {
    return showCategory(chat, action.slice(4));
  }

  if (action.startsWith("method:")) {
    return showMethod(chat, action.slice(7));
  }

  if (!isAdmin(user)) return;

  const db = await getDB(event);

  if (action === "admin") {
    return adminPanel(chat);
  }

  if (action === "addcat") {
    db.pending[user] = { action: "category" };
    await saveDB(db);
    return send(chat, "Send the category name:");
  }

  if (action === "addmethod") {
    const categories = Object.values(db.categories);

    if (!categories.length) {
      return send(chat, "First create a category.");
    }

    return send(chat, "Select category:", {
      reply_markup: keyboard(
        categories.map(c => [{
          text: c.name,
          callback_data: `pick:${c.id}`
        }])
      )
    });
  }

  if (action.startsWith("pick:")) {
    db.pending[user] = {
      action: "title",
      category: action.slice(5)
    };

    await saveDB(db);
    return send(chat, "Send method title:");
  }

  if (action === "delcats") {
    const rows = Object.values(db.categories).map(c => [{
      text: "🗑 " + c.name,
      callback_data: `dc:${c.id}`
    }]);

    rows.push([{
      text: "⬅️ Back",
      callback_data: "admin"
    }]);

    return send(chat, "Select category to delete:", {
      reply_markup: keyboard(rows)
    });
  }

  if (action.startsWith("dc:")) {
    const id = action.slice(3);

    delete db.categories[id];

    for (const m of Object.values(db.methods)) {
      if (m.category === id) {
        delete db.methods[m.id];
      }
    }

    await saveDB(db);
    return send(chat, "Category deleted.");
  }

  if (action === "delmethods") {
    const rows = Object.values(db.methods).map(m => [{
      text: "🗑 " + m.title,
      callback_data: `dm:${m.id}`
    }]);

    rows.push([{
      text: "⬅️ Back",
      callback_data: "admin"
    }]);

    return send(chat, "Select method to delete:", {
      reply_markup: keyboard(rows)
    });
  }

  if (action.startsWith("dm:")) {
    delete db.methods[action.slice(3)];

    await saveDB(db);
    return send(chat, "Method deleted.");
  }

  if (action === "users") {
    const users = Object.values(db.users);

    if (!users.length) {
      return send(chat, "No users yet.");
    }

    for (const u of users.slice(0, 25)) {
      await send(chat,
        `👤 ${u.name}\nID: ${u.id}\nUsername: @${u.username || "Not set"}\nStatus: ${u.banned ? "BANNED" : "ACTIVE"}`,
        {
          reply_markup: keyboard([[
            {
              text: u.banned ? "Unban" : "Ban",
              callback_data: `ban:${u.id}`
            }
          ]])
        }
      );
    }

    return;
  }

  if (action.startsWith("ban:")) {
    const id = action.slice(4);

    if (!db.users[id]) {
      return send(chat, "User not found.");
    }

    db.users[id].banned = !db.users[id].banned;

    await saveDB(db);

    return send(chat, "User status updated.");
  }
}

// INCOMING MESSAGES
async function handleMessage(msg, event) {
  if (!msg.from || msg.chat.type !== "private") return;

  const id = String(msg.from.id);
  const chat = msg.chat.id;
  const text = msg.text || "";

  const db = await getDB(event);

  if (!isAdmin(id) && db.users[id]?.banned) {
    return send(chat, "You are blocked from this bot.");
  }

  if (!db.users[id]) {
    db.users[id] = {
      id,
      name: msg.from.first_name || "User",
      username: msg.from.username || "",
      banned: false
    };

    await saveDB(db);

    if (ADMIN_ID) {
      await send(ADMIN_ID,
        `New user started bot\n\nName: ${msg.from.first_name || "User"}\nID: ${id}\nUsername: @${msg.from.username || "Not set"}`
      );
    }
  }

  if (text === "/start") {
    return home(chat, id);
  }

  if (text === "/panel" && isAdmin(id)) {
    return adminPanel(chat);
  }

  const state = db.pending[id];

  if (state && isAdmin(id)) {
    if (state.action === "category") {
      const cid = Date.now().toString();

      db.categories[cid] = {
        id: cid,
        name: text.slice(0, 60)
      };

      delete db.pending[id];

      await saveDB(db);

      return send(chat, "✅ Category added successfully.");
    }

    if (state.action === "title") {
      db.pending[id] = {
        action: "body",
        category: state.category,
        title: text.slice(0, 100)
      };

      await saveDB(db);

      return send(chat, "Now send the method script:");
    }

    if (state.action === "body") {
      const mid = Date.now().toString();

      db.methods[mid] = {
        id: mid,
        category: state.category,
        title: state.title,
        body: text.slice(0, 3500)
      };

      delete db.pending[id];

      await saveDB(db);

      return send(chat, "✅ Method added successfully.");
    }
  }

  return send(chat, "Send /start to open the bot.");
}

// NETLIFY FUNCTION
exports.handler = async event => {
  try {
    if (!TOKEN) {
      return {
        statusCode: 500,
        body: "BOT_TOKEN missing"
      };
    }

    global.currentEvent = event;

    connectLambda(event);

    const update = JSON.parse(event.body || "{}");

    if (update.callback_query) {
      await handleCallback(update.callback_query, event);
    }

    if (update.message) {
      await handleMessage(update.message, event);
    }

    return {
      statusCode: 200,
      body: "OK"
    };

  } catch (error) {
    console.error("BOT ERROR:", error);

    return {
      statusCode: 500,
      body: "BOT ERROR"
    };
  }
};
