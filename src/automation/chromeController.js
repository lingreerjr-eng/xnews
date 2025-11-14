const { setTimeout: wait } = require('timers/promises');

const WebSocketGlobal = typeof WebSocket !== 'undefined' ? WebSocket : null;

if (!WebSocketGlobal) {
  throw new Error('WebSocket global is unavailable. Use Node.js 18+ or install a WebSocket polyfill.');
}

class ChromeController {
  constructor(options = {}) {
    this.host = options.host || '127.0.0.1';
    this.port = options.port || 9222;
    this.targetFilter = options.targetFilter || (target => target.type === 'page');
    this.wsUrl = null;
    this.socket = null;
    this.messageId = 0;
    this.pending = new Map();
    this.eventWaiters = [];
    this.connected = false;
    this.defaultTimeout = options.timeout || 10000;
  }

  async ensureConnection() {
    if (this.connected) {
      return;
    }

    const targetInfo = await this.fetchDebuggerTarget();
    if (!targetInfo || !targetInfo.webSocketDebuggerUrl) {
      throw new Error('Unable to discover Chrome target. Ensure Chrome was started with --remote-debugging-port=9222.');
    }
    this.wsUrl = targetInfo.webSocketDebuggerUrl;
    await this.openSocket();
    await Promise.all([
      this.send('Page.enable'),
      this.send('DOM.enable'),
      this.send('Runtime.enable'),
    ]);
    this.connected = true;
  }

  async fetchDebuggerTarget() {
    const listUrl = `http://${this.host}:${this.port}/json/list`;
    const versionUrl = `http://${this.host}:${this.port}/json/version`;

    const targets = [];
    try {
      const res = await fetch(listUrl, { method: 'GET' });
      if (res.ok) {
        const json = await res.json();
        targets.push(...json);
      }
    } catch (error) {
      throw new Error(`Unable to reach Chrome debugger at ${listUrl}: ${error.message}`);
    }

    if (targets.length > 0) {
      const match = targets.find(this.targetFilter);
      if (match) {
        return match;
      }
    }

    const res = await fetch(versionUrl, { method: 'GET' });
    if (!res.ok) {
      throw new Error(`Unable to query Chrome version endpoint: ${res.status}`);
    }
    return res.json();
  }

  async openSocket() {
    if (!this.wsUrl) {
      throw new Error('WebSocket debugger URL unknown.');
    }

    if (this.socket && this.socket.readyState === WebSocketGlobal.OPEN) {
      return;
    }

    this.socket = new WebSocketGlobal(this.wsUrl);

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out connecting to Chrome debugger.')), 5000);
      this.socket.addEventListener('open', () => {
        clearTimeout(timeout);
        resolve();
      });
      this.socket.addEventListener('error', err => {
        clearTimeout(timeout);
        reject(err);
      });
    });

    this.socket.addEventListener('message', event => {
      try {
        const data = JSON.parse(event.data);
        if (data.id) {
          const pending = this.pending.get(data.id);
          if (pending) {
            this.pending.delete(data.id);
            if (data.error) {
              pending.reject(new Error(data.error.message || 'Unknown Chrome protocol error'));
            } else {
              pending.resolve(data.result);
            }
          }
        } else if (data.method) {
          this.eventWaiters = this.eventWaiters.filter(waiter => {
            if (waiter.method === data.method) {
              waiter.resolve(data.params || {});
              return false;
            }
            return true;
          });
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to process Chrome message', error);
      }
    });

    this.socket.addEventListener('close', () => {
      this.connected = false;
      for (const [, pending] of this.pending) {
        pending.reject(new Error('Chrome connection closed'));
      }
      this.pending.clear();
    });
  }

  async send(method, params = {}, timeoutMs = this.defaultTimeout) {
    await this.ensureConnection();
    const id = ++this.messageId;
    const payload = JSON.stringify({ id, method, params });
    const promise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Chrome command ${method} timed out`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: result => {
          clearTimeout(timeout);
          resolve(result);
        },
        reject: error => {
          clearTimeout(timeout);
          reject(error);
        },
      });
    });
    this.socket.send(payload);
    return promise;
  }

  waitForEvent(method, timeoutMs = this.defaultTimeout) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.eventWaiters = this.eventWaiters.filter(waiter => waiter !== entry);
        reject(new Error(`Timed out waiting for Chrome event ${method}`));
      }, timeoutMs);

      const entry = {
        method,
        resolve: params => {
          clearTimeout(timeout);
          resolve(params);
        },
      };

      this.eventWaiters.push(entry);
    });
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    await this.waitForEvent('Page.loadEventFired', 15000).catch(() => {});
  }

  async getNodeId(selector) {
    const { root } = await this.send('DOM.getDocument', { depth: -1 });
    const result = await this.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    if (!result || !result.nodeId) {
      throw new Error(`Could not find element for selector: ${selector}`);
    }
    return result.nodeId;
  }

  async click(selector) {
    const nodeId = await this.getNodeId(selector);
    const { model } = await this.send('DOM.getBoxModel', { nodeId });
    if (!model || !model.content) {
      throw new Error(`Unable to determine layout box for ${selector}`);
    }
    const [x1, y1, x2, y2, x3, y3, x4, y4] = model.content;
    const x = (x1 + x3) / 2;
    const y = (y1 + y3) / 2;
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  async type(selector, text) {
    await this.send('Runtime.evaluate', {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) { throw new Error('Element not found for typing'); }
        const tag = (el.tagName || '').toLowerCase();
        if ('value' in el && tag !== 'div') {
          el.focus();
          el.value = ${JSON.stringify(text)};
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          el.textContent = ${JSON.stringify(text)};
        }
        return true;
      })();`,
      awaitPromise: false,
    });
  }

  async scrollBy(x, y) {
    await this.send('Runtime.evaluate', {
      expression: `window.scrollBy(${Number(x) || 0}, ${Number(y) || 0});`,
    });
  }

  async wait(seconds) {
    const duration = Math.max(0, Number(seconds) || 0);
    if (duration === 0) {
      return;
    }
    await wait(duration * 1000);
  }

  async screenshot() {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    return data;
  }

  async close() {
    if (this.socket && this.socket.readyState === WebSocketGlobal.OPEN) {
      this.socket.close();
    }
    this.connected = false;
    this.pending.clear();
    this.eventWaiters = [];
  }
}

module.exports = { ChromeController };
