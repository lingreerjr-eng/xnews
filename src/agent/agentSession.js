const { ChromeController } = require('../automation/chromeController');
const { chatWithOllama } = require('./ollamaClient');
const { parseActionPlan } = require('./instructionParser');

class AgentSession {
  constructor(options = {}) {
    this.model = options.model || process.env.OLLAMA_MODEL || 'llama3';
    this.chrome = new ChromeController({ port: options.chromePort || 9222 });
    this.conversation = [
      {
        role: 'system',
        content: `You are a browser automation agent. Respond with JSON in the following shape:\n\n{\n  "thoughts": "short reasoning",\n  "actions": [\n    { "type": "goto", "url": "https://example.com" },\n    { "type": "click", "selector": "css selector" },\n    { "type": "type", "selector": "css selector", "value": "text" },\n    { "type": "wait", "seconds": 3 },\n    { "type": "scroll", "value": "down", "meta": { "x": 0, "y": 400 } }\n  ]\n}\n\nOnly output valid JSON. Use simple CSS selectors.`,
      },
    ];
    this.pendingActions = [];
    this.paused = true;
    this.running = false;
    this.lastPlan = null;
    this.errorState = null;
  }

  getStatus() {
    return {
      paused: this.paused,
      running: this.running,
      pendingActions: this.pendingActions.map(action => ({ ...action })),
      lastPlan: this.lastPlan,
      error: this.errorState ? this.errorState.message : null,
      model: this.model,
    };
  }

  async addUserInstruction(text) {
    this.conversation.push({ role: 'user', content: text });

    let response;
    try {
      response = await chatWithOllama(this.conversation, { model: this.model });
    } catch (error) {
      this.errorState = error;
      throw error;
    }

    this.conversation.push({ role: 'assistant', content: response });

    let plan;
    try {
      plan = parseActionPlan(response);
      this.lastPlan = plan;
      this.pendingActions.push(...plan.actions.map(action => ({ ...action })));
      this.errorState = null;
    } catch (error) {
      this.errorState = error;
      throw error;
    }

    if (!this.paused) {
      await this.runPendingActions();
    }

    return plan;
  }

  async runPendingActions() {
    if (this.running || this.paused) {
      return;
    }

    this.running = true;
    while (!this.paused && this.pendingActions.length > 0) {
      const action = this.pendingActions.shift();
      try {
        // eslint-disable-next-line no-await-in-loop
        await this.executeAction(action);
      } catch (error) {
        this.errorState = error;
        this.running = false;
        throw error;
      }
    }
    this.running = false;
  }

  async executeAction(action) {
    if (!action || !action.type) {
      return;
    }

    switch (action.type) {
      case 'goto':
      case 'open':
      case 'navigate':
        if (!action.url) {
          throw new Error('Navigation action missing URL.');
        }
        await this.chrome.navigate(action.url);
        break;
      case 'click':
        if (!action.selector) {
          throw new Error('Click action missing selector.');
        }
        await this.chrome.click(action.selector);
        break;
      case 'type':
      case 'fill':
        if (!action.selector) {
          throw new Error('Type action missing selector.');
        }
        await this.chrome.type(action.selector, action.value || '');
        break;
      case 'wait':
        await this.chrome.wait(action.seconds || action.value || 1);
        break;
      case 'scroll':
        if (action.meta && (action.meta.x || action.meta.y)) {
          await this.chrome.scrollBy(action.meta.x || 0, action.meta.y || 0);
        } else if (typeof action.value === 'string') {
          const direction = action.value.toLowerCase();
          const distance = direction === 'up' ? -400 : 400;
          await this.chrome.scrollBy(0, distance);
        }
        break;
      case 'screenshot':
        await this.chrome.screenshot();
        break;
      default:
        throw new Error(`Unknown action type: ${action.type}`);
    }
  }

  pause() {
    this.paused = true;
  }

  async resume() {
    this.paused = false;
    await this.runPendingActions();
  }

  reset() {
    this.paused = true;
    this.running = false;
    this.pendingActions = [];
    this.lastPlan = null;
    this.errorState = null;
    this.conversation = this.conversation.slice(0, 1);
  }
}

module.exports = { AgentSession };
