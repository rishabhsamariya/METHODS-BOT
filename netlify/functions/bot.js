const TELEGRAM_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = String(process.env.ADMIN_ID);

const { connectLambda, getStore } = require("@netlify/blobs");

const API = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

async function tg(method, data) {
  const res = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  return res.json();
}

async function getData(store) {
  return await store.get("database", { type: "json" }) || {
    categories: {},
    pending: {},
    deletions: []
  };
}

async function saveData(store, data) {
  await store.setJSON("database", data);
}

function isAdmin(id) {
  return String(id) === ADMIN_ID;
}

function adminKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "➕ Add Category", callback_data: "addcat" }],
      [{ text: "✏️ Rename Category", callback_data: "renamecat" }],
      [{ text: "🗑 Delete Category", callback_data: "deletecat" }],
      [{ text: "➕ Add Method", callback_data: "addmethod" }],
      [{ text: "✏️ Edit Method", callback_data: "editmethod" }],
      [{ text: "🗑 Delete Method", callback_data: "deletemethod" }],
      [{ text: "📚 View Categories", callback_data: "viewcats" }]
    ]
  };
}

async function sendAdminPanel(chatId) {
  await tg("sendMessage", {
    chat_id: chatId,
    text: "👑 METHODS BOT ADMIN PANEL\n\nSelect an option:",
    reply_markup: adminKeyboard()
  });
}

function categoryButtons(data, prefix) {
  return Object.keys(data.categories).map((name, i) => [{
    text: name,
    callback_data: `${prefix}:${i}`
  }]);
}

function methodButtons(data, prefix) {
  const buttons = [];

  Object.entries(data.categories).forEach(([category, methods], ci) => {
    Object.keys(methods).forEach((title, mi) => {
      buttons.push([{
        text: `${category} / ${title}`.slice(0, 60),
        callback_data: `${prefix}:${ci}:${mi}`
      }]);
    });
  });

  return buttons;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 200, body: "Bot is running" };
  }

  try {
    if (!TELEGRAM_TOKEN || !ADMIN_ID) {
      throw new Error("BOT_TOKEN or ADMIN_ID missing");
    }

    // Important: Initialize Blobs for Lambda-compatible functions.
    connectLambda(event);

    const store = getStore("methods-database");
    const data = await getData(store);

    const update = JSON.parse(event.body || "{}");

    // MESSAGE HANDLER
    if (update.message) {
      const msg = update.message;
      const chatId = msg.chat.id;
      const userId = msg.from.id;
      const text = msg.text || "";

      if (text === "/start") {
        const buttons = categoryButtons(data, "cat");

        await tg("sendMessage", {
          chat_id: chatId,
          text: "👋 Welcome to Methods Bot!\n\nSelect your category:",
          reply_markup: { inline_keyboard: buttons }
        });
      }

      if (text === "/admin" && isAdmin(userId)) {
        await sendAdminPanel(chatId);
      }

      if (text === "/cancel" && isAdmin(userId)) {
        delete data.pending[userId];
        await saveData(store, data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "❌ Action cancelled."
        });
      }

      // ADMIN INPUT
      if (isAdmin(userId) && data.pending[userId] && text && !text.startsWith("/")) {
        const state = data.pending[userId];

        if (state.action === "addcat") {
          if (data.categories[text]) {
            await tg("sendMessage", {
              chat_id: chatId,
              text: "This category already exists."
            });
          } else {
            data.categories[text] = {};
            delete data.pending[userId];
            await saveData(store, data);

            await tg("sendMessage", {
              chat_id: chatId,
              text: "✅ Category created successfully!"
            });

            await sendAdminPanel(chatId);
          }
        }

        else if (state.action === "renamecat") {
          const oldName = state.category;

          if (data.categories[text]) {
            await tg("sendMessage", {
              chat_id: chatId,
              text: "This category already exists."
            });
          } else {
            data.categories[text] = data.categories[oldName];
            delete data.categories[oldName];
            delete data.pending[userId];

            await saveData(store, data);

            await tg("sendMessage", {
              chat_id: chatId,
              text: "✅ Category renamed!"
            });

            await sendAdminPanel(chatId);
          }
        }

        else if (state.action === "addtitle") {
          state.title = text;
          state.action = "addcontent";

          await saveData(store, data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "📝 Now send the COMPLETE method content."
          });
        }

        else if (state.action === "addcontent") {
          data.categories[state.category][state.title] = text;

          delete data.pending[userId];
          await saveData(store, data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "✅ Method added successfully!"
          });

          await sendAdminPanel(chatId);
        }

        else if (state.action === "edit") {
          data.categories[state.category][state.title] = text;

          delete data.pending[userId];
          await saveData(store, data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "✅ Method updated successfully!"
          });

          await sendAdminPanel(chatId);
        }
      }
    }

    // BUTTON HANDLER
    if (update.callback_query) {
      const q = update.callback_query;
      const chatId = q.message.chat.id;
      const userId = q.from.id;
      const value = q.data;

      await tg("answerCallbackQuery", {
        callback_query_id: q.id
      });

      if (!isAdmin(userId) && (
        value === "addcat" ||
        value === "addmethod" ||
        value === "editmethod" ||
        value === "deletemethod" ||
        value === "renamecat" ||
        value === "deletecat" ||
        value === "viewcats"
      )) {
        return { statusCode: 200, body: "OK" };
      }

      if (value === "addcat" && isAdmin(userId)) {
        data.pending[userId] = { action: "addcat" };
        await saveData(store, data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "✏️ Send the new category name.\n\n/cancel to cancel."
        });
      }

      else if (value === "addmethod" && isAdmin(userId)) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select category:",
          reply_markup: {
            inline_keyboard: categoryButtons(data, "addcatmethod")
          }
        });
      }

      else if (value.startsWith("addcatmethod:") && isAdmin(userId)) {
        const ci = Number(value.split(":")[1]);
        const category = Object.keys(data.categories)[ci];

        if (!category) return { statusCode: 200, body: "OK" };

        data.pending[userId] = {
          action: "addtitle",
          category
        };

        await saveData(store, data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "✏️ Send the method heading."
        });
      }

      else if (value === "editmethod" && isAdmin(userId)) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select method to edit:",
          reply_markup: {
            inline_keyboard: methodButtons(data, "edit")
          }
        });
      }

      else if (value.startsWith("edit:") && isAdmin(userId)) {
        const [, ci, mi] = value.split(":");

        const category = Object.keys(data.categories)[Number(ci)];
        const title = Object.keys(data.categories[category] || {})[Number(mi)];

        if (!category || !title) return { statusCode: 200, body: "OK" };

        data.pending[userId] = {
          action: "edit",
          category,
          title
        };

        await saveData(store, data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: `Send replacement content for:\n${title}`
        });
      }

      else if (value === "deletemethod" && isAdmin(userId)) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select method to delete:",
          reply_markup: {
            inline_keyboard: methodButtons(data, "delmethod")
          }
        });
      }

      else if (value.startsWith("delmethod:") && isAdmin(userId)) {
        const [, ci, mi] = value.split(":");

        const category = Object.keys(data.categories)[Number(ci)];
        const title = Object.keys(data.categories[category] || {})[Number(mi)];

        if (category && title) {
          delete data.categories[category][title];
          await saveData(store, data);
        }

        await tg("sendMessage", {
          chat_id: chatId,
          text: "🗑 Method deleted."
        });

        await sendAdminPanel(chatId);
      }

      else if (value === "renamecat" && isAdmin(userId)) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select category:",
          reply_markup: {
            inline_keyboard: categoryButtons(data, "rename")
          }
        });
      }

      else if (value.startsWith("rename:") && isAdmin(userId)) {
        const ci = Number(value.split(":")[1]);
        const category = Object.keys(data.categories)[ci];

        if (category) {
          data.pending[userId] = {
            action: "renamecat",
            category
          };

          await saveData(store, data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "Send the new category name."
          });
        }
      }

      else if (value === "deletecat" && isAdmin(userId)) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select category to delete:",
          reply_markup: {
            inline_keyboard: categoryButtons(data, "delcat")
          }
        });
      }

      else if (value.startsWith("delcat:") && isAdmin(userId)) {
        const ci = Number(value.split(":")[1]);
        const category = Object.keys(data.categories)[ci];

        if (category) {
          delete data.categories[category];
          await saveData(store, data);
        }

        await tg("sendMessage", {
          chat_id: chatId,
          text: "🗑 Category deleted."
        });

        await sendAdminPanel(chatId);
      }

      else if (value === "viewcats" && isAdmin(userId)) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "📚 Categories:\n\n" +
            (Object.keys(data.categories).join("\n") || "No categories yet.")
        });
      }

      else if (value.startsWith("cat:")) {
        const ci = Number(value.split(":")[1]);
        const category = Object.keys(data.categories)[ci];

        if (!category) return { statusCode: 200, body: "OK" };

        const methods = Object.keys(data.categories[category]);

        const buttons = methods.map((title, mi) => [{
          text: title,
          callback_data: `method:${ci}:${mi}`
        }]);

        buttons.push([{
          text: "🏠 Main Menu",
          callback_data: "home"
        }]);

        await tg("sendMessage", {
          chat_id: chatId,
          text: `📂 ${category}\n\nSelect a method:`,
          reply_markup: { inline_keyboard: buttons }
        });
      }

      else if (value.startsWith("method:")) {
        const [, ci, mi] = value.split(":");

        const category = Object.keys(data.categories)[Number(ci)];
        const title = Object.keys(data.categories[category] || {})[Number(mi)];

        if (!category || !title) return { statusCode: 200, body: "OK" };

        const content = data.categories[category][title];

        const result = await tg("sendMessage", {
          chat_id: chatId,
          text: `📌 ${title}\n\n${content}`,
          protect_content: !isAdmin(userId)
        });

        // Save user message for scheduled deletion.
        if (!isAdmin(userId) && result.ok) {
          data.deletions.push({
            chat_id: chatId,
            message_id: result.result.message_id,
            delete_at: Date.now() + 3600000
          });

          await saveData(store, data);
        }
      }

      else if (value === "home") {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "🏠 Main Menu",
          reply_markup: {
            inline_keyboard: categoryButtons(data, "cat")
          }
        });
      }
    }

    return { statusCode: 200, body: "OK" };

  } catch (error) {
    console.error("BOT ERROR:", error);

    return {
      statusCode: 500,
      body: "Internal error"
    };
  }
};
