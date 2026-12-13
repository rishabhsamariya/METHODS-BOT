const { connectLambda, getStore } = require("@netlify/blobs");

const TOKEN = process.env.BOT_TOKEN;
const ADMIN = String(process.env.ADMIN_ID || "");
const API = `https://api.telegram.org/bot${TOKEN}`;

let store;

async function database() {
  if (!store) store = getStore("methods-database");

  let data = await store.get("database", { type: "json" });

  if (!data) {
    data = {
      categories: {},
      methods: {},
      users: {},
      pending: {}
    };
    await store.setJSON("database", data);
  }

  return data;
}

async function save(data) {
  await store.setJSON("database", data);
}

async function tg(method, data) {
  const r = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  return r.json();
}

async function send(id, text, extra = {}) {
  return tg("sendMessage", {
    chat_id: id,
    text,
    protect_content: true,
    ...extra
  });
}

const admin = id => String(id) === ADMIN;

const keyboard = rows => ({ inline_keyboard: rows });

async function home(chat, user) {
  const db = await database();

  const rows = Object.values(db.categories).map(c => [{
    text: c.name,
    callback_data: `cat:${c.id}`
  }]);

  if (admin(user)) {
    rows.push([{ text: "⚙️ Admin Panel", callback_data: "admin" }]);
  }

  await send(chat, "📚 ALL PAID METHODS\n\nSelect a category:", {
    reply_markup: keyboard(rows)
  });
}

async function category(chat, id) {
  const db = await database();
  const c = db.categories[id];

  if (!c) return send(chat, "Category not found.");

  const methods = Object.values(db.methods)
    .filter(m => m.category === id);

  const rows = methods.map(m => [{
    text: m.title,
    callback_data: `method:${m.id}`
  }]);

  rows.push([{ text: "⬅️ Back", callback_data: "home" }]);

  await send(chat, `📂 ${c.name}\n\nSelect a method:`, {
    reply_markup: keyboard(rows)
  });
}

async function showMethod(chat, id) {
  const db = await database();
  const m = db.methods[id];

  if (!m) return send(chat, "Method not found.");

  await send(chat, `📖 ${m.title}\n\n${m.body}`, {
    reply_markup: keyboard([
      [{ text: "⬅️ Back", callback_data: `cat:${m.category}` }],
      [{ text: "🏠 Home", callback_data: "home" }]
    ])
  });
}

async function panel(chat) {
  await send(chat, "⚙️ ADMIN PANEL", {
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

async function callback(q) {
  const chat = q.message.chat.id;
  const user = q.from.id;
  const action = q.data;

  await tg("answerCallbackQuery", {
    callback_query_id: q.id
  });

  if (action === "home") return home(chat, user);

  if (action.startsWith("cat:")) {
    return category(chat, action.slice(4));
  }

  if (action.startsWith("method:")) {
    return showMethod(chat, action.slice(7));
  }

  if (!admin(user)) return;

  const db = await database();

  if (action === "admin") return panel(chat);

  if (action === "addcat") {
    db.pending[user] = { action: "category" };
    await save(db);
    return send(chat, "Send category name:");
  }

  if (action === "addmethod") {
    const cats = Object.values(db.categories);

    if (!cats.length) {
      return send(chat, "First add a category.");
    }

    return send(chat, "Select category:", {
      reply_markup: keyboard(cats.map(c => [{
        text: c.name,
        callback_data: `pick:${c.id}`
      }]))
    });
  }

  if (action.startsWith("pick:")) {
    db.pending[user] = {
      action: "title",
      category: action.slice(5)
    };
    await save(db);
    return send(chat, "Send method title:");
  }

  if (action === "delcats") {
    const rows = Object.values(db.categories).map(c => [{
      text: "🗑 " + c.name,
      callback_data: `dc:${c.id}`
    }]);

    return send(chat, "Select category to delete:", {
      reply_markup: keyboard(rows)
    });
  }

  if (action.startsWith("dc:")) {
    const id = action.slice(3);
    delete db.categories[id];

    for (const m of Object.values(db.methods)) {
      if (m.category === id) delete db.methods[m.id];
    }

    await save(db);
    return send(chat, "Category deleted.");
  }

  if (action === "delmethods") {
    const rows = Object.values(db.methods).map(m => [{
      text: "🗑 " + m.title,
      callback_data: `dm:${m.id}`
    }]);

    return send(chat, "Select method to delete:", {
      reply_markup: keyboard(rows)
    });
  }

  if (action.startsWith("dm:")) {
    delete db.methods[action.slice(3)];
    await save(db);
    return send(chat, "Method deleted.");
  }

  if (action === "users") {
    const users = Object.values(db.users);

    if (!users.length) return send(chat, "No users yet.");

    for (const u of users.slice(0, 25)) {
      await send(chat,
        `Name: ${u.name}\nID: ${u.id}\nUsername: @${u.username || "None"}\nStatus: ${u.banned ? "Banned" : "Active"}`,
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
    if (!db.users[id]) return send(chat, "User not found.");

    db.users[id].banned = !db.users[id].banned;
    await save(db);

    return send(chat, "User status updated.");
  }
}

async function message(msg) {
  if (!msg.from || msg.chat.type !== "private") return;

  const id = String(msg.from.id);
  const chat = msg.chat.id;
  const text = msg.text || "";

  const db = await database();

  if (!admin(id) && db.users[id]?.banned) {
    return send(chat, "You are blocked from this bot.");
  }

  if (!db.users[id]) {
    db.users[id] = {
      id,
      name: msg.from.first_name || "User",
      username: msg.from.username || "",
      banned: false
    };

    await save(db);

    if (ADMIN) {
      await send(ADMIN,
        `New user started bot\nName: ${msg.from.first_name || "User"}\nID: ${id}\nUsername: @${msg.from.username || "None"}`
      );
    }
  }

  if (text === "/start") return home(chat, id);
  if (text === "/panel" && admin(id)) return panel(chat);

  const state = db.pending[id];

  if (state && admin(id)) {
    if (state.action === "category") {
      const cid = Date.now().toString();

      db.categories[cid] = {
        id: cid,
        name: text.slice(0, 60)
      };

      delete db.pending[id];
      await save(db);

      return send(chat, "✅ Category added successfully.");
    }

    if (state.action === "title") {
      db.pending[id] = {
        action: "body",
        category: state.category,
        title: text.slice(0, 100)
      };

      await save(db);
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
      await save(db);

      return send(chat, "✅ Method added successfully.");
    }
  }

  return send(chat, "Send /start to open the bot.");
}

exports.handler = async event => {
  try {
    await connectLambda(event);

    if (event.httpMethod !== "POST") {
      return { statusCode: 200, body: "Bot active" };
    }

    const update = JSON.parse(event.body || "{}");

    if (update.callback_query) {
      await callback(update.callback_query);
    } else if (update.message) {
      await message(update.message);
    }

    return { statusCode: 200, body: "OK" };

  } catch (error) {
    console.error(error);
    return { statusCode: 500, body: "Bot error" };
  }
};
