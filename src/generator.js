import JSZip from 'jszip';
import { 
    cleanName, 
    AssetAnalyzer 
} from './processors.js';

import { WebSimDetector } from './websim-detector.js';
import { websimToDevvitPolyfill } from './devvit-bridge.js';

import {
    generatePackageJson,
    generateDevvitYaml,
    generateViteConfig,
    tsConfig,
    getMainTsx,
    simpleLoggerJs,
    websimSocketPolyfill,
    websimStubsJs,
    websimPackageJs,
    jsxDevProxy,
    validateScript,
    setupScript,
    generateReadme
} from './templates.js';

export async function generateDevvitZip(projectMeta, assets, includeReadme = true) {
    const zip = new JSZip();
    
    const safeId = projectMeta.project.id ? projectMeta.project.id.slice(0, 6) : '000000';
    const rawSlug = projectMeta.project.slug || "websim-game";
    const projectSlug = cleanName(`${rawSlug}-${safeId}`);
    const projectTitle = projectMeta.project.title || "WebSim Game";

    // Initialize Analyzers
    const analyzer = new AssetAnalyzer();
    const websimDetector = new WebSimDetector();
    const clientFiles = {};

    console.log('[Generator] Starting WebSim → Devvit conversion...');

    // 1. Process Assets for Client Folder AND Detect WebSim APIs
    for (const [path, content] of Object.entries(assets)) {
        if (path.includes('..')) continue;

        if (/\.(js|mjs|ts|jsx|tsx)$/i.test(path)) {
            const processed = analyzer.processJS(content, path);
            const { code: finalCode } = websimDetector.processScript(processed, path);
            clientFiles[path] = finalCode;
        } else if (path.endsWith('.html')) {
            const { html, extractedScripts } = analyzer.processHTML(content, path.split('/').pop());
            
            extractedScripts.forEach(script => {
                const { code } = websimDetector.processScript(script.content, script.filename);
                script.content = code;
            });
            
            const finalHtml = websimDetector.processHTML(html, path);
            clientFiles[path] = finalHtml;
            
            extractedScripts.forEach(script => {
                const parts = path.split('/');
                parts.pop();
                const dir = parts.join('/');
                const fullPath = dir ? `${dir}/${script.filename}` : script.filename;
                clientFiles[fullPath] = script.content;
            });
        } else if (path.endsWith('.css')) {
            clientFiles[path] = analyzer.processCSS(content, path);
        } else {
            clientFiles[path] = content;
        }
    }

    // Get detection summary
    const apiSummary = websimDetector.getSummary();
    console.log('[Generator] WebSim API Detection Summary:', apiSummary);

    // Identify Index for Devvit Main.tsx
    let indexPath = 'index.html'; 
    for (const p of Object.keys(clientFiles)) {
        if (p.endsWith('index.html')) {
            indexPath = p;
            break; 
        }
    }

    // 2. Generate Config Files
    const hasRemotion = !!analyzer.dependencies['remotion'];
    const hasReact = hasRemotion || !!analyzer.dependencies['react'];

    const extraDevDeps = {};
    if (hasReact) {
        extraDevDeps['@vitejs/plugin-react'] = '^4.2.0';
        extraDevDeps['@babel/core'] = '^7.23.0';
        extraDevDeps['@babel/preset-react'] = '^7.23.0';
    }

    if (apiSummary.needsDevvitBridge) {
        console.log('[Generator] Adding Devvit dependencies for WebSim API bridge...');
    }

    zip.file("package.json", generatePackageJson(projectSlug, analyzer.dependencies, extraDevDeps));
    zip.file("devvit.yaml", generateDevvitYaml(projectSlug));
    zip.file("vite.config.js", generateViteConfig({ hasReact, hasRemotion }));
    zip.file("tsconfig.json", tsConfig);
    zip.file(".gitignore", "node_modules\n.devvit\nwebroot/assets");

    if (includeReadme) {
        const baseReadme = generateReadme(projectTitle, `https://websim.ai/p/${projectMeta.project.id}`);
        const migrationNotes = websimDetector.generateMigrationNotes();
        const fullReadme = baseReadme + '\n\n' + migrationNotes;
        zip.file("README.md", fullReadme);
    }

    zip.file("scripts/setup.js", setupScript);
    zip.file("scripts/validate.js", validateScript);

    // 3. Client Folder (Source)
    const clientFolder = zip.folder("client");
    const publicFolder = clientFolder.folder("public");

    for (const [path, content] of Object.entries(clientFiles)) {
        if (/\.(html|js|mjs|ts|jsx|tsx|css|scss)$/i.test(path)) {
            clientFolder.file(path, content);
        } else {
            publicFolder.file(path, content);
        }
    }

    // Add Polyfills to Client
    clientFolder.file("logger.js", simpleLoggerJs);
    clientFolder.file("websim_socket.js", websimSocketPolyfill);
    clientFolder.file("websim_stubs.js", websimStubsJs);
    clientFolder.file("websim_package.js", websimPackageJs);
    clientFolder.file("jsx-dev-proxy.js", jsxDevProxy);

    // Add Devvit Bridge Client-Side Polyfill if needed
    if (apiSummary.needsDevvitBridge) {
        console.log('[Generator] Injecting Devvit bridge polyfill...');
        clientFolder.file("devvit-bridge-client.js", websimToDevvitPolyfill);
    }

    // Add Remotion Bridge if needed
    if (hasRemotion) {
        clientFolder.file("remotion_bridge.js", `
export * from 'remotion';
export { Player } from '@remotion/player';
        `.trim());
    }

    // 4. Source Code (Devvit Main.tsx + Bridge)
    const srcFolder = zip.folder("src");
    srcFolder.file("main.tsx", getMainTsx(projectTitle, indexPath, apiSummary.needsDevvitBridge));
    
    if (apiSummary.needsDevvitBridge) {
        console.log('[Generator] Adding server-side Devvit bridge...');
        srcFolder.file("devvit-bridge.ts", getDevvitBridgeServerCode());
    }

    console.log('[Generator] Conversion complete!');
    
    const blob = await zip.generateAsync({ type: "blob" });
    return { blob, filename: `${projectSlug}-devvit.zip` };
}

function getDevvitBridgeServerCode() {
    return `// src/devvit-bridge.ts
// Server-side bridge for WebSim → Devvit API translation

import type { Context } from '@devvit/public-api';

export class DevvitBridge {
  private context: Context;
  private messageHandlers: Map<string, Function> = new Map();
  
  constructor(context: Context) {
    this.context = context;
    this.setupHandlers();
  }

  private setupHandlers() {
    this.messageHandlers.set('db:hGetAll', this.handleRedisHGetAll.bind(this));
    this.messageHandlers.set('db:hSet', this.handleRedisHSet.bind(this));
    this.messageHandlers.set('db:hDel', this.handleRedisHDel.bind(this));
    this.messageHandlers.set('db:get', this.handleRedisGet.bind(this));
    this.messageHandlers.set('db:set', this.handleRedisSet.bind(this));
    this.messageHandlers.set('db:del', this.handleRedisDel.bind(this));
    this.messageHandlers.set('user:getInfo', this.handleGetUserInfo.bind(this));
    this.messageHandlers.set('user:getAvatar', this.handleGetAvatar.bind(this));
    this.messageHandlers.set('user:getCurrent', this.handleGetCurrentUser.bind(this));
  }

  async handleMessage(type: string, data: any): Promise<any> {
    const handler = this.messageHandlers.get(type);
    if (!handler) {
      throw new Error(\`Unknown message type: \${type}\`);
    }
    return await handler(data);
  }

  private async handleRedisHGetAll(data: { key: string }) {
    try {
      const result = await this.context.redis.hGetAll(data.key);
      return { success: true, data: result || {} };
    } catch (error: any) {
      console.error('[Redis] hGetAll error:', error);
      return { success: false, error: error.message };
    }
  }

  private async handleRedisHSet(data: { key: string, fields: Record<string, string> }) {
    try {
      await this.context.redis.hSet(data.key, data.fields);
      return { success: true };
    } catch (error: any) {
      console.error('[Redis] hSet error:', error);
      return { success: false, error: error.message };
    }
  }

  private async handleRedisHDel(data: { key: string, fields: string[] }) {
    try {
      await this.context.redis.hDel(data.key, data.fields);
      return { success: true };
    } catch (error: any) {
      console.error('[Redis] hDel error:', error);
      return { success: false, error: error.message };
    }
  }

  private async handleRedisGet(data: { key: string }) {
    try {
      const result = await this.context.redis.get(data.key);
      return { success: true, data: result };
    } catch (error: any) {
      console.error('[Redis] get error:', error);
      return { success: false, error: error.message };
    }
  }

  private async handleRedisSet(data: { key: string, value: string }) {
    try {
      await this.context.redis.set(data.key, data.value);
      return { success: true };
    } catch (error: any) {
      console.error('[Redis] set error:', error);
      return { success: false, error: error.message };
    }
  }

  private async handleRedisDel(data: { keys: string[] }) {
    try {
      await this.context.redis.del(data.keys);
      return { success: true };
    } catch (error: any) {
      console.error('[Redis] del error:', error);
      return { success: false, error: error.message };
    }
  }

  private async handleGetUserInfo(data: { userId?: string, username?: string }) {
    try {
      let user;
      
      if (data.userId) {
        user = await this.context.reddit.getUserById(data.userId);
      } else if (data.username) {
        user = await this.context.reddit.getUserByUsername(data.username);
      } else {
        user = await this.context.reddit.getCurrentUser();
      }

      if (!user) {
        return { success: false, error: 'User not found' };
      }

      const snoovatarUrl = await this.context.reddit.getSnoovatarUrl(user.username);

      return {
        success: true,
        data: {
          id: user.id,
          username: user.username,
          avatarUrl: snoovatarUrl || this.getDefaultAvatar(),
          createdAt: user.createdAt
        }
      };
    } catch (error: any) {
      console.error('[User] getInfo error:', error);
      return { success: false, error: error.message };
    }
  }

  private async handleGetAvatar(data: { username: string }) {
    try {
      const snoovatarUrl = await this.context.reddit.getSnoovatarUrl(data.username);
      return {
        success: true,
        data: snoovatarUrl || this.getDefaultAvatar()
      };
    } catch (error: any) {
      console.error('[User] getAvatar error:', error);
      return { success: false, error: error.message, data: this.getDefaultAvatar() };
    }
  }

  private async handleGetCurrentUser(_data: any) {
    try {
      const user = await this.context.reddit.getCurrentUser();
      
      if (!user) {
        return {
          success: true,
          data: {
            id: 'anonymous',
            username: 'Guest',
            avatarUrl: this.getDefaultAvatar(),
            isAnonymous: true
          }
        };
      }

      const snoovatarUrl = await this.context.reddit.getSnoovatarUrl(user.username);

      return {
        success: true,
        data: {
          id: user.id,
          username: user.username,
          avatarUrl: snoovatarUrl || this.getDefaultAvatar(),
          isAnonymous: false
        }
      };
    } catch (error: any) {
      console.error('[User] getCurrentUser error:', error);
      return { 
        success: false, 
        error: error.message,
        data: {
          id: 'anonymous',
          username: 'Guest',
          avatarUrl: this.getDefaultAvatar(),
          isAnonymous: true
        }
      };
    }
  }

  private getDefaultAvatar(): string {
    return 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"%3E%3Ccircle cx="50" cy="50" r="50" fill="%233b82f6"/%3E%3Ctext x="50" y="50" text-anchor="middle" dy=".3em" fill="white" font-size="40" font-family="Arial"%3E?%3C/text%3E%3C/svg%3E';
  }
}
`;
}

