const { connectLambda, getStore } = require("@netlify/blobs");

const TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = String(process.env.ADMIN_ID || "");
const API = `https://api.telegram.org/bot${TOKEN}`;

let store;

async function db() {
  if (!store) store = getStore("methods-database");
  return store;
}

async function read(key, fallback) {
  const s = await db();
  return (await s.get(key, { type: "json" })) ?? fallback;
}

async function write(key, value) {
  const s = await db();
  await s.setJSON(key, value);
}

async function tg(method, data) {
  const r = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  return r.json();
}

async function send(chatId, text, extra = {}) {
  const result = await tg("sendMessage", {
    chat_id: chatId,
    text,
    protect_content: true,
    ...extra
  });

  if (result.ok && result.result?.message_id) {
    const queue = await read("delete_queue", []);
    queue.push({
      chat_id: chatId,
      message_id: result.result.message_id,
      delete_at: Date.now() + 60 * 60 * 1000
    });
    await write("delete_queue", queue);
  }

  return result;
}

const isAdmin = id => String(id) === ADMIN_ID;

function buttons(rows) {
  return { inline_keyboard: rows };
}

async function notifyAdmin(user) {
  const users = await read("users", {});
  const id = String(user.id);

  if (users[id]?.notified) return;

  users[id] = {
    ...users[id],
    id,
    name: [user.first_name, user.last_name].filter(Boolean).join(" "),
    username: user.username || "",
    banned: false,
    notified: true
  };

  await write("users", users);

  if (ADMIN_ID) {
    await send(ADMIN_ID,
      `New user started the bot\n\nName: ${users[id].name}\nID: ${id}\nUsername: @${user.username || "Not set"}\nProfile: tg://user?id=${id}`
    );
  }
}

async function home(chatId, userId) {
  const cats = await read("categories", []);

  const rows = cats.map(c => [{
    text: c.name,
    callback_data: `cat:${c.id}`
  }]);

  if (isAdmin(userId)) {
    rows.push([{ text: "⚙️ Admin Panel", callback_data: "admin" }]);
  }

  rows.push([{ text: "🔄 Refresh", callback_data: "home" }]);

  await send(chatId, "📚 METHODS BOT\n\nSelect a category:", {
    reply_markup: buttons(rows)
  });
}

async function showCategory(chatId, categoryId) {
  const cats = await read("categories", []);
  const methods = await read("methods", []);

  const category = cats.find(c => c.id === categoryId);
  if (!category) return send(chatId, "Category not found.");

  const items = methods.filter(m => m.category === categoryId);

  const rows = items.map(m => [{
    text: m.title,
    callback_data: `method:${m.id}`
  }]);

  rows.push([{ text: "⬅️ Back", callback_data: "home" }]);

  await send(chatId, `📂 ${category.name}\n\nSelect a method:`, {
    reply_markup: buttons(rows)
  });
}

async function showMethod(chatId, methodId) {
  const methods = await read("methods", []);
  const method = methods.find(m => m.id === methodId);

  if (!method) return send(chatId, "Method not found.");

  await send(chatId, `📖 ${method.title}\n\n${method.body}`, {
    reply_markup: buttons([
      [{ text: "⬅️ Back", callback_data: `cat:${method.category}` }],
      [{ text: "🏠 Home", callback_data: "home" }]
    ])
  });
}

async function adminPanel(chatId) {
  await send(chatId, "⚙️ ADMIN PANEL\n\nChoose an action:", {
    reply_markup: buttons([
      [{ text: "➕ Add Category", callback_data: "addcat" }],
      [{ text: "➕ Add Method", callback_data: "addmethod" }],
      [{ text: "📝 Manage Categories", callback_data: "managecats" }],
      [{ text: "📝 Manage Methods", callback_data: "managemethods" }],
      [{ text: "👥 Users List", callback_data: "users" }],
      [{ text: "🏠 Home", callback_data: "home" }]
    ])
  });
}

async function callback(q) {
  const data = q.data;
  const chatId = q.message.chat.id;
  const userId = q.from.id;

  await tg("answerCallbackQuery", { callback_query_id: q.id });

  if (data === "home") return home(chatId, userId);

  if (data.startsWith("cat:")) {
    return showCategory(chatId, data.slice(4));
  }

  if (data.startsWith("method:")) {
    return showMethod(chatId, data.slice(7));
  }

  if (!isAdmin(userId)) return;

  if (data === "admin") return adminPanel(chatId);

  if (data === "addcat") {
    await write(`state_${userId}`, { action: "addcat" });
    return send(chatId, "Send the new category name:");
  }

  if (data === "addmethod") {
    const cats = await read("categories", []);

    if (!cats.length) {
      return send(chatId, "First create a category.");
    }

    return send(chatId, "Select category:", {
      reply_markup: buttons(cats.map(c => [{
        text: c.name,
        callback_data: `pickcat:${c.id}`
      }]))
    });
  }

  if (data.startsWith("pickcat:")) {
    await write(`state_${userId}`, {
      action: "method_title",
      category: data.slice(8)
    });
    return send(chatId, "Send the method title:");
  }

  if (data === "managecats") {
    const cats = await read("categories", []);
    const rows = cats.map(c => [
      { text: `🗑 ${c.name}`, callback_data: `delcat:${c.id}` }
    ]);
    rows.push([{ text: "⬅️ Admin Panel", callback_data: "admin" }]);

    return send(chatId, "Select a category to delete:", {
      reply_markup: buttons(rows)
    });
  }

  if (data.startsWith("delcat:")) {
    const id = data.slice(7);
    const cats = await read("categories", []);
    const methods = await read("methods", []);

    await write("categories", cats.filter(c => c.id !== id));
    await write("methods", methods.filter(m => m.category !== id));

    return send(chatId, "Category and its methods deleted.");
  }

  if (data === "managemethods") {
    const methods = await read("methods", []);
    const rows = methods.map(m => [
      { text: `🗑 ${m.title}`, callback_data: `delmethod:${m.id}` }
    ]);
    rows.push([{ text: "⬅️ Admin Panel", callback_data: "admin" }]);

    return send(chatId, "Select a method to delete:", {
      reply_markup: buttons(rows)
    });
  }

  if (data.startsWith("delmethod:")) {
    const id = data.slice(10);
    const methods = await read("methods", []);

    await write("methods", methods.filter(m => m.id !== id));
    return send(chatId, "Method deleted.");
  }

  if (data === "users") {
    const users = await read("users", {});
    const ids = Object.keys(users);

    if (!ids.length) return send(chatId, "No users yet.");

    for (const id of ids.slice(0, 30)) {
      const u = users[id];

      await send(chatId,
        `👤 ${u.name || "User"}\nID: ${id}\nUsername: @${u.username || "Not set"}\nStatus: ${u.banned ? "BANNED" : "ACTIVE"}`,
        {
          reply_markup: buttons([[
            {
              text: u.banned ? "Unban" : "Ban",
              callback_data: `ban:${id}`
            }
          ]])
        }
      );
    }
    return;
  }

  if (data.startsWith("ban:")) {
    const id = data.slice(4);
    const users = await read("users", {});

    if (!users[id]) return send(chatId, "User not found.");

    users[id].banned = !users[id].banned;
    await write("users", users);

    return send(chatId, `User ${users[id].banned ? "banned" : "unbanned"}.`);
  }
}

async function message(msg) {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const text = msg.text || "";

  if (!msg.from || msg.chat.type !== "private") return;

  if (!isAdmin(userId)) {
    const users = await read("users", {});
    if (users[String(userId)]?.banned) {
      return send(chatId, "You are blocked from using this bot.");
    }
  }

  await notifyAdmin(msg.from);

  if (text === "/start") return home(chatId, userId);

  if (text === "/panel" && isAdmin(userId)) {
    return adminPanel(chatId);
  }

  const state = await read(`state_${userId}`, null);

  if (state && isAdmin(userId)) {
    if (state.action === "addcat") {
      const cats = await read("categories", []);
      cats.push({
        id: Date.now().toString(),
        name: text.slice(0, 60)
      });

      await write("categories", cats);
      await write(`state_${userId}`, null);
      return send(chatId, "✅ Category added.");
    }

    if (state.action === "method_title") {
      await write(`state_${userId}`, {
        action: "method_body",
        category: state.category,
        title: text.slice(0, 100)
      });
      return send(chatId, "Now send the complete method content:");
    }

    if (state.action === "method_body") {
      const methods = await read("methods", []);

      methods.push({
        id: Date.now().toString(),
        category: state.category,
        title: state.title,
        body: text.slice(0, 3500)
      });

      await write("methods", methods);
      await write(`state_${userId}`, null);

      return send(chatId, "✅ Method added.");
    }
  }

  if (text === "/users" && isAdmin(userId)) {
    return send(chatId, "Open Admin Panel → Users List.");
  }

  if (msg.photo || msg.document) {
    return send(chatId, "Please send text for this action.");
  }

  return send(chatId, "Use /start to open the bot.");
}

exports.handler = async (event) => {
  try {
    await connectLambda(event);

    if (!TOKEN) {
      return { statusCode: 500, body: "BOT_TOKEN missing" };
    }

    if (event.httpMethod !== "POST") {
      return { statusCode: 200, body: "METHODS BOT ACTIVE" };
    }

    const update = JSON.parse(event.body || "{}");

    if (update.callback_query) {
      await callback(update.callback_query);
    } else if (update.message) {
      await message(update.message);
    }

    return { statusCode: 200, body: "OK" };
  } catch (error) {
    console.error("BOT ERROR:", error);
    return { statusCode: 500, body: "ERROR" };
  }
};
