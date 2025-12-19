export const getMainTsx = (title, webviewPath, needsBridge = false) => {
  const bridgeImport = needsBridge ? `import { DevvitBridge } from './devvit-bridge.js';` : '';
  const bridgeInit = needsBridge ? `
const activeBridges = new Map<string, DevvitBridge>();
` : '';

  const bridgeSetup = needsBridge ? `
    const postId = context.postId || 'preview';
    
    if (!activeBridges.has(postId)) {
      activeBridges.set(postId, new DevvitBridge(context));
    }
    
    const bridge = activeBridges.get(postId)!;
` : '';

  const onMessageHandler = needsBridge ? `
      const onMessage = async (msg: any) => {
        if (msg.type === 'devvit-bridge') {
          const { type, data, messageId } = msg.data || {};
          
          try {
            const result = await bridge.handleMessage(type, data);
            context.ui.webView.postMessage('gameview', {
              type: 'devvit-response',
              data: { messageId, result }
            });
          } catch (error: any) {
            console.error(\`[Devvit] Error handling \${type}:\`, error);
            context.ui.webView.postMessage('gameview', {
              type: 'devvit-response',
              data: { messageId, error: error.message }
            });
          }
          return;
        }

        // Handle Console Logs
        if (msg.type === 'console' && msg.args) {
          const prefix = '[Web]';
          const args = [prefix, ...(msg.args || [])];
          if (msg.level === 'error') console.error(...args);
          else if (msg.level === 'warn') console.warn(...args);
          else if (msg.level === 'info') console.log(...args);
          else console.log(...args);
        }
      };
` : `
      const onMessage = (msg: any) => {
        if (msg.type === 'console' && msg.args) {
          const prefix = '[Web]';
          const args = [prefix, ...(msg.args || [])];
          if (msg.level === 'error') console.error(...args);
          else if (msg.level === 'warn') console.warn(...args);
          else if (msg.level === 'info') console.log(...args);
          else console.log(...args);
        }
      };
`;

  return `/** @jsx Devvit.createElement */
/** @jsxFrag Devvit.Fragment */

import { Devvit, useState, useChannel } from '@devvit/public-api';
${bridgeImport}

Devvit.configure({
  redditAPI: true,
  redis: true,
  realtime: true,
});
${bridgeInit}
Devvit.addCustomPostType({
  name: 'WebSim Game',
  height: 'tall',
  render: (context) => {
    const [key, setKey] = useState(0);${bridgeSetup}
    
    const channel = useChannel({
      name: 'websim_global',
      onMessage: (msg) => {
        context.ui.webView.postMessage('gameview', {
          type: 'WEBSIM_SOCKET_EVT',
          payload: msg
        });
      },
    });

    channel.subscribe();

    ${onMessageHandler}

    return (
      <vstack height="100%" width="100%" alignment="center middle">
        <webview
          id="gameview"
          url="${webviewPath}"
          width="100%"
          height="100%"
          key={key.toString()}
          onMessage={onMessage}
        />
        <vstack padding="medium" gap="medium">
            <button icon="refresh" onPress={() => setKey(k => k + 1)}>Reload Game</button>
            <text size="small" color="neutral-content-weak">Logs are piped to terminal</text>
        </vstack>
      </vstack>
    );
  },
});

Devvit.addMenuItem({
  label: 'Create ${title.replace(/'/g, "\\'")}',
  location: 'subreddit',
  onPress: async (_event, context) => {
    const { reddit, ui } = context;
    try {
      const subreddit = await reddit.getCurrentSubreddit();
      const post = await reddit.submitPost({
        title: '${title.replace(/'/g, "\\'")}',
        subredditName: subreddit.name,
        preview: (
          <vstack height="100%" width="100%" alignment="center middle">
            <text size="large">Loading Game...</text>
          </vstack>
        ),
      });
      ui.showToast('Game created!');
      ui.navigateTo(post);
    } catch (error) {
      console.error('Error creating post:', error);
      ui.showToast('Failed to create game post');
    }
  },
});

export default Devvit;
`;
};

