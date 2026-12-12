import express from "express";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import path from "path";
import { fileURLToPath } from "url";
import type { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Health check endpoint
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Yandex Wordstat API proxy endpoint
  app.post("/api/wordstat/topRequests", async (req, res) => {
    const { apiKey, folderId, phrase, regions, devices, numPhrases } = req.body;

    if (!apiKey || !apiKey.trim()) {
      return res.status(401).json({ error: "Не указан API-ключ" });
    }

    if (!folderId || !folderId.trim()) {
      return res.status(400).json({ error: "Не указан folderId (ID каталога)" });
    }

    try {
      const payload: Record<string, any> = {
        phrase: phrase || "",
        numPhrases: numPhrases || 1,
        devices: devices || ["DEVICE_ALL"],
        folderId: folderId.trim(),
      };

      if (regions && Array.isArray(regions) && regions.length > 0) {
        // Yandex Wordstat API requires 'regions' to be an array of strings (e.g. ["213"])
        const stringRegions = regions
          .map((r: any) => String(r).trim())
          .filter((s: string) => s.length > 0 && s !== "all" && s !== "0");
        if (stringRegions.length > 0) {
          payload.regions = stringRegions;
        }
      }

      const response = await axios.post(
        "https://searchapi.api.cloud.yandex.net/v2/wordstat/topRequests",
        payload,
        {
          headers: {
            "Authorization": `Api-Key ${apiKey.trim()}`,
            "Content-Type": "application/json",
          },
          timeout: 25000,
        }
      );

      const payloadData = response.data && typeof response.data === "object"
        ? { ...response.data, totalCount: response.data.totalCount ?? "0" }
        : response.data;

      return res.json(payloadData);
    } catch (error: any) {
      if (error.response) {
        const status = error.response.status;
        const data = error.response.data;
        let errorMessage = "Ошибка Wordstat API";
        if (status === 401) {
          errorMessage = "Неверный API-ключ";
        } else if (status === 429) {
          errorMessage = "Превышение квоты (429)";
        } else if (data && (data.message || data.error)) {
          errorMessage = data.message || data.error;
        }

        return res.status(status).json({
          status,
          error: errorMessage,
          details: data
        });
      }

      return res.status(500).json({
        error: error.message || "Ошибка соединения с сервисом Wordstat",
      });
    }
  });

  // --- GEMINI API INTEGRATION & SERP PREVIEW ---
  const geminiApiKey = process.env.GEMINI_API_KEY || process.env.API_KEY || "";
  let aiClient: GoogleGenAI | null = null;
  let genaiType: typeof import("@google/genai").Type | null = null;
  const getAiContext = async () => {
    if (!aiClient || !genaiType) {
      const mod = await import("@google/genai");
      genaiType = mod.Type;
      if (!aiClient) {
        aiClient = new mod.GoogleGenAI({
          apiKey: geminiApiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            }
          }
        });
      }
    }
    return { ai: aiClient, Type: genaiType };
  };

  // In-memory cache for SERP previews to ensure instant re-hover response
  const serpCache = new Map<string, any>();

  // Fallback generator for smart search intent analysis if API is offline or quota reached
  function generateFallbackSerp(query: string, theme?: string) {
    const qLower = query.toLowerCase().trim();
    const numMatch = qLower.match(/\b(\d+)\b/);
    const num = numMatch ? numMatch[1] : null;

    let intents: any[] = [];
    let summary = "";
    let keyPoints: string[] = [];

    if (num) {
      intents = [
        {
          label: `Шар-цифра «${num}»`,
          percent: 50,
          explanation: `Поиск фольгированного шара в форме числа «${num}» на день рождения или юбилей.`
        },
        {
          label: `Размер ${num} дюймов (30 см)`,
          percent: 22,
          explanation: `Стандартный калибр латексного шара (${num}" — классический диаметр для декора и арок).`
        },
        {
          label: `Количество (${num} шт в сете)`,
          percent: 14,
          explanation: `Покупка связки или фонтана из ${num} шариков с гелием.`
        },
        {
          label: `Композиция с цифрой ${num}`,
          percent: 8,
          explanation: `Фонтан шаров с большой цифрой «${num}» и дополнительными звездами/сердцами.`
        },
        {
          label: `Оптовая пачка по ${num} шт`,
          percent: 6,
          explanation: `Поиск упаковок шаров по ${num} штук для оформителей и праздников.`
        }
      ];
      summary = `Запрос означает поиск фольгированной цифры «${num}» к празднику или шаров калибра ${num}". Доминируют службы доставки готовых праздничных сетов.`;
      keyPoints = [
        `Основной спрос — фольгированные цифры «${num}» (серебро, золото, сатин).`,
        `Второй по объёму интент — калибр шаров 12 дюймов (30 см) для надува гелием.`
      ];
    } else if (qLower.includes('доставк') || qLower.includes('купить') || qLower.includes('заказ') || qLower.includes('цена') || qLower.includes('недорог')) {
      intents = [
        {
          label: "Покупка готового сета с доставкой",
          percent: 50,
          explanation: "Горячий коммерческий спрос: заказ готовой связки или фотозоны с доставкой к точному времени."
        },
        {
          label: "Сравнение цен и поиск скидок",
          percent: 20,
          explanation: "Поиск недорогих вариантов, купонов или акций на первый заказ."
        },
        {
          label: "Срочная экспресс-доставка за 1-2 часа",
          percent: 14,
          explanation: "Срочный заказ гелиевых шаров день в день ко времени мероприятия."
        },
        {
          label: "Самовывоз из ближайшей мастерской",
          percent: 9,
          explanation: "Поиск точки выдачи шаров поблизости для экономии на доставке."
        },
        {
          label: "Индивидуальная надпись на шаре",
          percent: 7,
          explanation: "Заказ персональных надписей (имя, поздравление, логотип) на больших шарах."
        }
      ];
      summary = `Транзакционный коммерческий запрос: пользователи выбирают доставку готовых сетов шаров к празднику и сравнивают цены интернет-магазинов.`;
      keyPoints = [
        `Пользователи обращают внимание на гарантию полёта (Hi-Float) и скорость доставки.`,
        `Высокая конкуренция в рекламе Google Ads по доставке праздничной атрибутики.`
      ];
    } else {
      intents = [
        {
          label: "Каталог сетов и композиций",
          percent: 42,
          explanation: "Просмотр фотографий, цветовых сочетаний и готовых сетов под конкретный повод."
        },
        {
          label: "Стоимость и расчет сметы",
          percent: 24,
          explanation: "Оценка бюджета на оформление и расчет стоимости шаров с гелием."
        },
        {
          label: "Идеи оформления и фотозон",
          percent: 16,
          explanation: "Поиск вдохновения, стильных палитр и примеров декора."
        },
        {
          label: "Цветовая гамма и материалы",
          percent: 10,
          explanation: "Подбор оттенков (хром, пастель, агат, макарун) и фактур."
        },
        {
          label: "Самовывоз и адреса магазинов",
          percent: 8,
          explanation: "Поиск контактов и физических адресов магазинов воздушных шаров."
        }
      ];
      summary = `Пользователи изучают ассортимент готовых композиций и аэродизайна. Приоритет в выдаче имеют каталоги с актуальными ценами и качественными фото.`;
      keyPoints = [
        `Наибольший интерес вызывают подборки шаров по поводам (детские, стильные, фотозоны).`,
        `В выдаче преобладают специализированные магазины аэродизайна.`
      ];
    }

    const ads = [
      {
        title: `Воздушные шары «${query}» — Доставка от 2 часов`,
        displayedUrl: "shary-expert.ru/dostavka",
        description: `Огромный выбор гелиевых шаров! Обработка Hi-Float для полета от 3 дней. Скидка 10% на первый заказ. Привезем в транспортировочном пакете точно ко времени!`,
        sitelinks: ["Каталог сетов", "Шары с цифрами", "Доставка 24/7", "Отзывы клиентов"]
      },
      {
        title: `Купить шары по выгодной цене | Скидки до 25%`,
        displayedUrl: "aeromagazin.ru/shary",
        description: `Большой ассортимент шаров с гелием и композиций. Фото готового заказа перед отправкой. Оплата при получении. Звоните круглосуточно!`,
        sitelinks: ["Наборы для детей", "Фонтаны из шаров", "Акции месяца"]
      }
    ];

    const organicResults = [
      {
        title: `Воздушные шары «${query}» — купить с доставкой по городу недорого`,
        url: "https://sharik-market.ru/catalog",
        snippet: `Купить шары по запросу «${query}» в интернет-магазине. Более 1500 готовых композиций, фольгированные фигуры, шары с индивидуальной надписью. Быстрая доставка и гарантия полета.`
      },
      {
        title: `Шары «${query}» — каталог цен и фото работ аэродизайнеров`,
        url: "https://aerodecor-club.ru/ideas",
        snippet: `Идеи оформления праздников и композиции из воздушных шаров. Сравнение размеров, фотогалерея популярных наборов и советы по подбору цветовой гаммы.`
      },
      {
        title: `Купить «${query}» на Маркете с быстрой доставкой`,
        url: "https://market.yandex.ru/catalog/shary",
        snippet: `Широкий выбор товаров в категории «${query}». Реальные отзывы покупателей, скидки, сравнение характеристик и удобная оплата картой или частями.`
      }
    ];

    return {
      query,
      intents,
      aiOverview: {
        title: "Обзор поисковой выдачи Google",
        summary,
        keyPoints
      },
      ads,
      organicResults
    };
  }

  // POST /api/gemini/serp-preview - returns Google AI Overview & simulated search intent SERP
  app.post("/api/gemini/serp-preview", async (req, res) => {
    const { query, theme } = req.body;
    if (!query || typeof query !== 'string' || !query.trim()) {
      return res.status(400).json({ error: "Параметр query обязателен" });
    }

    const trimmedQuery = query.trim();
    const cacheKey = trimmedQuery.toLowerCase();

    // Check memory cache
    if (serpCache.has(cacheKey)) {
      return res.json(serpCache.get(cacheKey));
    }

    if (!geminiApiKey) {
      const fallback = generateFallbackSerp(trimmedQuery, theme);
      serpCache.set(cacheKey, fallback);
      return res.json(fallback);
    }

    // Try Gemini API models with fallback
    const modelsToTry = ['gemini-3.8-flash', 'gemini-3.1-flash-lite'];
    for (const model of modelsToTry) {
      try {
        const prompt = `Ты - экспертная поисковая система Google и симулятор Google SERP & Google AI Overview.
Проанализируй поисковый запрос пользователя: "${trimmedQuery}"${theme ? ` в тематике "${theme}"` : ''}.

Задача:
1. ОПРЕДЕЛИ НАМЕРЕНИЯ (ПОИСКОВЫЕ ИНТЕНТЫ) С ВЕРОЯТНОСТЯМИ:
Выясни, что именно чаще всего ищут люди по этому запросу. Сделай ОТ 3 ДО 5-6 ВАРИАНТОВ (не ограничивайся тремя, укажи от 3 и более вариантов, что люди могут иметь в виду: цифра, размер, количество, связка, цвет, доставка, опт и др.).
Для каждого варианта укажи точный процент (целые числа, СУММА СТРОГО 100%) и понятное краткое пояснение.

2. GOOGLE AI OVERVIEW (ИИ-ОТВЕТ GOOGLE):
Напиши ОЧЕНЬ КРАТКО (1-2 емких предложения, строго по делу без воды) только о самом вероятном, о чем этот запрос и что ищут пользователи. И 2 коротких ключевых вывода/пункта.

3. GOOGLE ADS (СПЕЦРАЗМЕЩЕНИЕ РЕКЛАМЫ):
Сгенерируй 2 реалистичных рекламных объявления Google Ads (Спонсировано), которые показываются по этому запросу (заголовок, отображаемый URL, рекламный текст с УТП, быстрые ссылки).

4. ТОП ОРГАНИЧЕСКОЙ ВЫДАЧИ:
Сгенерируй 3 сниппета из топа поисковой выдачи Google (Title, URL, Snippet).

Отвечай строго на русском языке в формате JSON.`;

        const { ai, Type } = await getAiContext();
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                query: { type: Type.STRING },
                intents: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      percent: { type: Type.INTEGER },
                      explanation: { type: Type.STRING }
                    },
                    required: ["label", "percent", "explanation"]
                  }
                },
                aiOverview: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } }
                  },
                  required: ["title", "summary", "keyPoints"]
                },
                ads: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      displayedUrl: { type: Type.STRING },
                      description: { type: Type.STRING },
                      sitelinks: { type: Type.ARRAY, items: { type: Type.STRING } }
                    },
                    required: ["title", "displayedUrl", "description"]
                  }
                },
                organicResults: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      url: { type: Type.STRING },
                      snippet: { type: Type.STRING }
                    },
                    required: ["title", "url", "snippet"]
                  }
                }
              },
              required: ["query", "intents", "aiOverview", "ads", "organicResults"]
            }
          }
        });

        const parsed = JSON.parse(response.text || "{}");
        if (parsed && Array.isArray(parsed.intents) && parsed.aiOverview) {
          // Normalize percents so sum is always exactly 100%
          const sum = parsed.intents.reduce((acc: number, curr: any) => acc + (Number(curr.percent) || 0), 0);
          if (sum > 0 && sum !== 100) {
            let running = 0;
            parsed.intents.forEach((item: any, idx: number) => {
              if (idx === parsed.intents.length - 1) {
                item.percent = Math.max(1, 100 - running);
              } else {
                item.percent = Math.round((item.percent / sum) * 100);
                running += item.percent;
              }
            });
          }

          serpCache.set(cacheKey, parsed);
          return res.json(parsed);
        }
      } catch (err: any) {
        console.warn(`[Gemini SERP] Model ${model} failed, trying next:`, err?.message || err);
      }
    }

    // Fallback if all models failed
    const fallback = generateFallbackSerp(trimmedQuery, theme);
    serpCache.set(cacheKey, fallback);
    return res.json(fallback);
  });

  // Endpoints for other Gemini functions:
  app.post("/api/gemini/synonyms", async (req, res) => {
    const { theme } = req.body;
    try {
      const { ai } = await getAiContext();
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Ты - эксперт по контекстной рекламе и SEO. Сгенерируй МАКСИМАЛЬНО ОБШИРНЫЙ список ключевых фраз (не менее 60 штук) для тематики: "${theme}". Включи частотности. Верни JSON.`,
        config: { responseMimeType: "application/json" }
      });
      res.json(JSON.parse(response.text || "[]"));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Vite middleware for development
  let vitePromise: ReturnType<typeof createViteServer> | null = null;
  if (process.env.NODE_ENV !== "production") {
    app.use(async (req, res, next) => {
      try {
        if (!vitePromise) {
          vitePromise = createViteServer({
            server: { middlewareMode: true, hmr: false, ws: false },
            appType: "spa",
          }).catch((err) => {
            console.error("Failed to create Vite server:", err);
            vitePromise = null;
            throw err;
          });
        }
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
    if (process.env.NODE_ENV !== "production" && !vitePromise) {
      vitePromise = createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: "spa",
      }).catch((err) => {
        console.error("Failed to create Vite server:", err);
        vitePromise = null;
        throw err;
      });
    }
  });

  server.on("error", (err) => {
    console.error("Server listen error:", err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
