const TELEGRAM_TOKEN = process.env.BOT_TOKEN;
const ADMIN_USERNAME = "@YOUR_ADMIN_USERNAME";

const CATEGORIES = {
  "📸 Instagram": [
    ["Account Security Guide", "Instagram account ko secure karne aur recovery ke steps."],
    ["Former Username Guide", "Instagram former username settings ki information."],
    ["Meta Verified Guide", "Official Meta Verified application process."]
  ],
  "✈️ Telegram": [
    ["Limit Fix Appeal", "Telegram restrictions ke liye genuine appeal guide."],
    ["Unfreeze Appeal", "Frozen account ke liye support appeal template."],
    ["Scam Reporting", "Genuine scam evidence report karne ki guide."],
    ["Account Reporting", "Telegram official reporting process."]
  ],
  "🔵 Meta": [
    ["Meta Verified", "Official verification information."],
    ["Verified Waitlist", "Meta Verified availability support guide."]
  ],
  "📧 Gmail": [
    ["Gmail Guide", "Google account creation aur security guide."]
  ],
  "▶️ YouTube": [
    ["Premium Guide", "YouTube Premium plans aur official free trial information."]
  ],
  "📲 OTP Tools": [
    ["Twilio", "Authorized SMS testing ke liye Twilio guide."],
    ["Vonage", "Authorized SMS testing ke liye Vonage guide."]
  ],
  "🤖 Useful Bots": [
    ["PDF Bots", "@Pdf2imgbot\n@pdfbot\n@FileConvertBot"],
    ["OCR Bots", "@the_ocr_bot\n@Photo2text_bot"],
    ["Translation Bots", "@TranslateBot\n@g_translate_bot"],
    ["Music Bots", "@auddbot\n@SongIDbot"],
    ["Password Bots", "@KeyGeneratorBot\n@passgenbot"]
  ]
};

function mainMenu() {
  return {
    inline_keyboard: [
      ...Object.keys(CATEGORIES).map(name => [
        { text: name, callback_data: "cat:" + name }
      ]),
      [
        { text: "👨‍💻 Contact Admin", url: "https://t.me/" + ADMIN_USERNAME.replace("@", "") }
      ]
    ]
  };
}

async function telegram(method, data) {
  const response = await fetch(
    `https://api.telegram.org/bot${TELEGRAM_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    }
  );
  return response.json();
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 200, body: "Bot is running" };
  }

  try {
    const update = JSON.parse(event.body || "{}");

    if (update.message) {
      const chatId = update.message.chat.id;
      const text = update.message.text || "";

      if (text === "/start") {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "👋 Welcome to Methods Bot!\n\nSelect your category below:",
          reply_markup: mainMenu()
        });
      }
    }

    if (update.callback_query) {
      const query = update.callback_query;
      const chatId = query.message.chat.id;
      const messageId = query.message.message_id;
      const data = query.data;

      await telegram("answerCallbackQuery", {
        callback_query_id: query.id
      });

      if (data.startsWith("cat:")) {
        const category = data.substring(4);
        const methods = CATEGORIES[category];

        if (!methods) return { statusCode: 200, body: "OK" };

        const buttons = methods.map((method, index) => [{
          text: method[0],
          callback_data: `method:${Object.keys(CATEGORIES).indexOf(category)}:${index}`
        }]);

        buttons.push([{ text: "🔙 Main Menu", callback_data: "home" }]);

        await telegram("editMessageText", {
          chat_id: chatId,
          message_id: messageId,
          text: `📂 ${category}\n\nSelect a method:`,
          reply_markup: { inline_keyboard: buttons }
        });
      }

      else if (data.startsWith("method:")) {
        const [, categoryIndex, methodIndex] = data.split(":");
        const category = Object.keys(CATEGORIES)[Number(categoryIndex)];
        const method = CATEGORIES[category]?.[Number(methodIndex)];

        if (!method) return { statusCode: 200, body: "OK" };

        await telegram("editMessageText", {
          chat_id: chatId,
          message_id: messageId,
          text: `📌 ${method[0]}\n\n${method[1]}`,
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔙 Back", callback_data: "cat:" + category }],
              [{ text: "🏠 Main Menu", callback_data: "home" }]
            ]
          }
        });
      }

      else if (data === "home") {
        await telegram("editMessageText", {
          chat_id: chatId,
          message_id: messageId,
          text: "🏠 Main Menu\n\nSelect your category:",
          reply_markup: mainMenu()
        });
      }
    }

    return { statusCode: 200, body: "OK" };

  } catch (error) {
    console.error(error);
    return { statusCode: 200, body: "OK" };
  }
};
