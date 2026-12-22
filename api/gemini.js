module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Chave GEMINI_API_KEY não configurada na Vercel."
    });
  }

  try {
    const bodyData = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const { contents, systemInstruction, expectJson } = bodyData;

    if (!contents || !Array.isArray(contents)) {
      return res.status(400).json({ error: "Requisição inválida." });
    }

    const defaultModels = [
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite"
    ];

    const models = process.env.GEMINI_MODEL
      ? [process.env.GEMINI_MODEL, ...defaultModels.filter(m => m !== process.env.GEMINI_MODEL)]
      : defaultModels;

    const payload = {
      contents,
      generationConfig: { temperature: 0.7 }
    };

    if (systemInstruction) {
      payload.systemInstruction = { parts: [{ text: systemInstruction }] };
    }
    if (expectJson) {
      payload.generationConfig.responseMimeType = "application/json";
    }

    let lastError = "Nenhum modelo disponível no momento.";
    let lastStatus = 503;

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(payload)
      });

      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (text) {
          return res.status(200).json({ text, model });
        }
        lastError = "A IA retornou uma resposta vazia.";
        lastStatus = 502;
        continue;
      }

      const errMsg = data?.error?.message || `Erro da IA (${response.status})`;
      lastError = errMsg;
      lastStatus = response.status;

      if (response.status === 400 || response.status === 401 || response.status === 403) {
        if (!/high demand|overload|unavailable/i.test(errMsg)) {
          break;
        }
      }
    }

    return res.status(lastStatus).json({ error: lastError });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Erro interno no servidor." });
  }
};
