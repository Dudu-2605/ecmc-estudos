module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Chave GEMINI_API_KEY não configurada na Vercel (Settings > Environment Variables)."
    });
  }

  try {
    const bodyData = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const { contents, systemInstruction, expectJson } = bodyData;

    if (!contents || !Array.isArray(contents)) {
      return res.status(400).json({ error: "Requisição inválida." });
    }

    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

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

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || `Erro da IA (${response.status})`
      });
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    if (!text) {
      return res.status(502).json({ error: "A IA retornou uma resposta vazia." });
    }

    return res.status(200).json({ text });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Erro interno no servidor." });
  }
};
