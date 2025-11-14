function extractJsonBlock(text) {
  if (!text) {
    return null;
  }

  const fenceMatch = text.match(/```json\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    return fenceMatch[1];
  }

  const braceIndex = text.indexOf('{');
  if (braceIndex === -1) {
    return null;
  }

  const lastBrace = text.lastIndexOf('}');
  if (lastBrace === -1 || lastBrace <= braceIndex) {
    return null;
  }

  return text.slice(braceIndex, lastBrace + 1);
}

function parseActionPlan(text) {
  const jsonSnippet = extractJsonBlock(text);
  if (!jsonSnippet) {
    throw new Error('The model response did not include an actionable JSON block.');
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonSnippet);
  } catch (error) {
    throw new Error(`Unable to parse the JSON action plan: ${error.message}`);
  }

  const actions = Array.isArray(parsed.actions) ? parsed.actions : [];
  const thoughts = typeof parsed.thoughts === 'string' ? parsed.thoughts : '';

  return {
    raw: text,
    thoughts,
    actions: actions.map(action => ({
      type: typeof action.type === 'string' ? action.type.toLowerCase() : '',
      selector: action.selector || null,
      value: action.value || null,
      url: action.url || null,
      seconds: action.seconds || action.duration || null,
      meta: action.meta || null,
    })),
  };
}

module.exports = {
  parseActionPlan,
};
