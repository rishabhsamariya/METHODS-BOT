const TELEGRAM_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = String(process.env.ADMIN_ID);

const API = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

const { getStore } = require("@netlify/blobs");

const store = getStore("methods-database");

async function tg(method, data) {
  const response = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  return response.json();
}

async function getData() {
  return await store.get("database", { type: "json" }) || {
    categories: {},
    pending: {},
    deletions: []
  };
}

async function saveData(data) {
  await store.setJSON("database", data);
}

function isAdmin(id) {
  return String(id) === ADMIN_ID;
}

function mainKeyboard(data) {
  const buttons = Object.keys(data.categories).map(name => [{
    text: name,
    callback_data: "category|" + name
  }]);

  return { inline_keyboard: buttons };
}

async function adminPanel(chatId) {
  await tg("sendMessage", {
    chat_id: chatId,
    text: "👑 ADMIN CONTROL PANEL\n\nSelect an action:",
    reply_markup: {
      inline_keyboard: [
        [{ text: "➕ Add Category", callback_data: "addcat" }],
        [{ text: "➕ Add Method", callback_data: "addmethod" }],
        [{ text: "✏️ Edit Method", callback_data: "editmethod" }],
        [{ text: "🗑 Delete Method", callback_data: "deletemethod" }],
        [{ text: "📚 View Categories", callback_data: "viewcats" }]
      ]
    }
  });
}

async function handler(event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 200, body: "Bot is running" };
  }

  try {
    const update = JSON.parse(event.body || "{}");
    const data = await getData();

    // MESSAGE HANDLER
    if (update.message) {
      const msg = update.message;
      const chatId = msg.chat.id;
      const userId = msg.from.id;
      const text = msg.text || "";

      if (text === "/start") {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "👋 Welcome to Methods Bot!\n\nChoose a category:",
          reply_markup: mainKeyboard(data)
        });
      }

      if (text === "/admin" && isAdmin(userId)) {
        await adminPanel(chatId);
      }

      if (text === "/cancel" && isAdmin(userId)) {
        delete data.pending[userId];
        await saveData(data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "❌ Action cancelled."
        });
      }

      // ADMIN INPUT PROCESSING
      if (isAdmin(userId) && data.pending[userId] && !text.startsWith("/")) {
        const state = data.pending[userId];

        if (state.action === "category") {
          if (data.categories[text]) {
            await tg("sendMessage", {
              chat_id: chatId,
              text: "Category already exists. Try another name."
            });
            return { statusCode: 200, body: "OK" };
          }

          data.categories[text] = {};
          delete data.pending[userId];
          await saveData(data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "✅ Category created: " + text
          });

          await adminPanel(chatId);
        }

        else if (state.action === "title") {
          state.title = text;
          state.action = "content";
          await saveData(data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "📝 Send the complete method content now."
          });
        }

        else if (state.action === "content") {
          const category = state.category;

          data.categories[category][state.title] = text;

          delete data.pending[userId];
          await saveData(data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "✅ Method saved successfully!"
          });

          await adminPanel(chatId);
        }

        else if (state.action === "edit") {
          const category = state.category;
          const title = state.title;

          data.categories[category][title] = text;

          delete data.pending[userId];
          await saveData(data);

          await tg("sendMessage", {
            chat_id: chatId,
            text: "✅ Method updated successfully!"
          });

          await adminPanel(chatId);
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

      if (value === "addcat" && isAdmin(userId)) {
        data.pending[userId] = { action: "category" };
        await saveData(data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "✏️ Send the new category heading.\n\nSend /cancel to cancel."
        });
      }

      else if (value === "addmethod" && isAdmin(userId)) {
        const buttons = Object.keys(data.categories).map(name => [{
          text: name,
          callback_data: "chooseadd|" + name
        }]);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select category:",
          reply_markup: { inline_keyboard: buttons }
        });
      }

      else if (value.startsWith("chooseadd|") && isAdmin(userId)) {
        const category = value.split("|")[1];

        data.pending[userId] = {
          action: "title",
          category
        };

        await saveData(data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "✏️ Send method heading:"
        });
      }

      else if (value === "editmethod" && isAdmin(userId)) {
        const buttons = [];

        for (const category of Object.keys(data.categories)) {
          for (const title of Object.keys(data.categories[category])) {
            buttons.push([{
              text: title,
              callback_data: "edit|" + category + "|" + title
            }]);
          }
        }

        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select method to edit:",
          reply_markup: { inline_keyboard: buttons }
        });
      }

      else if (value.startsWith("edit|") && isAdmin(userId)) {
        const parts = value.split("|");
        const category = parts[1];
        const title = parts.slice(2).join("|");

        data.pending[userId] = {
          action: "edit",
          category,
          title
        };

        await saveData(data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "Send the replacement content for:\n" + title
        });
      }

      else if (value === "deletemethod" && isAdmin(userId)) {
        const buttons = [];

        for (const category of Object.keys(data.categories)) {
          for (const title of Object.keys(data.categories[category])) {
            buttons.push([{
              text: "🗑 " + title,
              callback_data: "delete|" + category + "|" + title
            }]);
          }
        }

        await tg("sendMessage", {
          chat_id: chatId,
          text: "Select method to delete:",
          reply_markup: { inline_keyboard: buttons }
        });
      }

      else if (value.startsWith("delete|") && isAdmin(userId)) {
        const parts = value.split("|");
        const category = parts[1];
        const title = parts.slice(2).join("|");

        delete data.categories[category][title];
        await saveData(data);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "🗑 Method deleted successfully."
        });

        await adminPanel(chatId);
      }

      else if (value === "viewcats" && isAdmin(userId)) {
        const names = Object.keys(data.categories);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "📚 Categories:\n\n" +
            (names.length ? names.join("\n") : "No categories yet.")
        });
      }

      else if (value.startsWith("category|")) {
        const category = value.substring(9);
        const methods = data.categories[category];

        if (!methods) return { statusCode: 200, body: "OK" };

        const buttons = Object.keys(methods).map(title => [{
          text: title,
          callback_data: "method|" + category + "|" + title
        }]);

        await tg("sendMessage", {
          chat_id: chatId,
          text: "📂 " + category + "\n\nSelect a method:",
          reply_markup: { inline_keyboard: buttons }
        });
      }

      else if (value.startsWith("method|")) {
        const parts = value.split("|");
        const category = parts[1];
        const title = parts.slice(2).join("|");

        const content = data.categories[category]?.[title];

        if (!content) return { statusCode: 200, body: "OK" };

        const result = await tg("sendMessage", {
          chat_id: chatId,
          text: "📌 " + title + "\n\n" + content,
          protect_content: !isAdmin(userId)
        });

        // Admin can copy and save; user messages are protected.
        if (!isAdmin(userId) && result.ok) {
          data.deletions.push({
            chat_id: chatId,
            message_id: result.result.message_id,
            delete_at: Date.now() + 60 * 60 * 1000
          });

          await saveData(data);
        }
      }
    }

    return { statusCode: 200, body: "OK" };

  } catch (error) {
    console.error(error);
    return { statusCode: 200, body: "Error handled" };
  }
}

exports.handler = handler;
