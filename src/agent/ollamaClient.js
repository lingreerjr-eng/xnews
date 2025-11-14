const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

async function chatWithOllama(messages, options = {}) {
  const body = {
    model: options.model || process.env.OLLAMA_MODEL || 'llama3',
    messages,
    stream: false,
    options: options.parameters || undefined,
  };

  const response = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Ollama request failed with status ${response.status}: ${text}`);
  }

  const json = await response.json();
  if (!json || !json.message || typeof json.message.content !== 'string') {
    throw new Error('Unexpected response from Ollama chat endpoint');
  }

  return json.message.content.trim();
}

module.exports = {
  chatWithOllama,
};
