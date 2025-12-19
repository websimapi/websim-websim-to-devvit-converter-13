// src/devvit-bridge.js
// Client-side polyfill for WebSim → Devvit bridge

export const websimToDevvitPolyfill = `
// Devvit Bridge Client Polyfill
// Intercepts WebSim API calls and routes them to Devvit server

console.log('[Devvit Bridge] Initializing WebSim compatibility layer...');

// Message ID generator
let messageIdCounter = 0;
const pendingMessages = new Map();

// Send message to Devvit server and wait for response
function sendToDevvit(type, data) {
  return new Promise((resolve, reject) => {
    const messageId = ++messageIdCounter;
    
    pendingMessages.set(messageId, { resolve, reject });
    
    window.parent.postMessage({
      type: 'devvit-bridge',
      data: { type, data, messageId }
    }, '*');
    
    // Timeout after 10 seconds
    setTimeout(() => {
      if (pendingMessages.has(messageId)) {
        pendingMessages.delete(messageId);
        reject(new Error('Devvit bridge timeout'));
      }
    }, 10000);
  });
}

// Listen for responses from Devvit
window.addEventListener('message', (event) => {
  if (event.data?.type === 'devvit-response') {
    const { messageId, result, error } = event.data.data || {};
    
    const pending = pendingMessages.get(messageId);
    if (pending) {
      pendingMessages.delete(messageId);
      
      if (error) {
        pending.reject(new Error(error));
      } else {
        pending.resolve(result);
      }
    }
  }
  
  // Handle realtime messages
  if (event.data?.type === 'devvit-realtime') {
    const { message } = event.data.data || {};
    if (window._devvitRealtimeCallbacks) {
      window._devvitRealtimeCallbacks.forEach(cb => {
        try { cb(message); } catch(e) { console.error(e); }
      });
    }
  }
});

// Polyfill for getUserAvatar helper
window.getUserAvatar = async function(username) {
  try {
    const result = await sendToDevvit('user:getAvatar', { username });
    return result.data || result;
  } catch(e) {
    console.warn('[Devvit Bridge] Failed to get avatar:', e);
    return 'data:image/svg+xml,%3Csvg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\"%3E%3Ccircle cx=\"50\" cy=\"50\" r=\"50\" fill=\"%233b82f6\"/%3E%3Ctext x=\"50\" y=\"50\" text-anchor=\"middle\" dy=\".3em\" fill=\"white\" font-size=\"40\" font-family=\"Arial\"%3E?%3C/text%3E%3C/svg%3E';
  }
};

// Override WebsimSocket.collection to use Devvit bridge
if (window.WebsimSocket) {
  const originalCollection = window.WebsimSocket.prototype.collection;
  
  window.WebsimSocket.prototype.collection = function(name) {
    const self = this;
    const listeners = [];
    let cachedData = [];
    
    // Poll for updates every 2 seconds
    const pollInterval = setInterval(async () => {
      try {
        const result = await sendToDevvit('db:hGetAll', { key: \`collection:\${name}\` });
        if (result.success) {
          const data = result.data || {};
          cachedData = Object.values(data).map(str => {
            try { return JSON.parse(str); } catch(e) { return null; }
          }).filter(Boolean);
          
          listeners.forEach(cb => {
            try { cb(cachedData); } catch(e) { console.error(e); }
          });
        }
      } catch(e) {
        console.warn('[Collection] Poll error:', e);
      }
    }, 2000);
    
    return {
      async create(data) {
        const id = Math.random().toString(36).substr(2, 12);
        const record = {
          id,
          ...data,
          created_at: new Date().toISOString(),
          username: self.peers?.[self.clientId]?.username || 'User'
        };
        
        await sendToDevvit('db:hSet', {
          key: \`collection:\${name}\`,
          fields: { [id]: JSON.stringify(record) }
        });
        
        return record;
      },
      
      async update(id, data) {
        const current = cachedData.find(r => r.id === id);
        if (!current) throw new Error('Record not found');
        
        const record = { ...current, ...data };
        
        await sendToDevvit('db:hSet', {
          key: \`collection:\${name}\`,
          fields: { [id]: JSON.stringify(record) }
        });
        
        return record;
      },
      
      async delete(id) {
        await sendToDevvit('db:hDel', {
          key: \`collection:\${name}\`,
          fields: [id]
        });
      },
      
      getList() {
        return cachedData.sort((a, b) => 
          new Date(b.created_at || 0) - new Date(a.created_at || 0)
        );
      },
      
      subscribe(cb) {
        listeners.push(cb);
        cb(cachedData);
        return () => {
          const idx = listeners.indexOf(cb);
          if (idx > -1) listeners.splice(idx, 1);
        };
      },
      
      filter(criteria) {
        const self = this;
        return {
          getList: () => self.getList().filter(r => {
            for (let key in criteria) {
              if (r[key] !== criteria[key]) return false;
            }
            return true;
          }),
          subscribe: (cb) => {
            const wrapped = (list) => cb(list.filter(r => {
              for (let key in criteria) {
                if (r[key] !== criteria[key]) return false;
              }
              return true;
            }));
            listeners.push(wrapped);
            wrapped(cachedData);
            return () => {
              const idx = listeners.indexOf(wrapped);
              if (idx > -1) listeners.splice(idx, 1);
            };
          }
        };
      }
    };
  };
}

console.log('[Devvit Bridge] WebSim compatibility layer ready!');
`;