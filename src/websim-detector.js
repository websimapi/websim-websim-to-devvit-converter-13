// src/websim-detector.js
// Automatically detects WebSim API usage and injects Devvit bridge

import MagicString from 'https://esm.sh/magic-string@0.30.5';

/**
 * Detects and replaces WebSim API calls with Devvit equivalents
 */
export class WebSimDetector {
  constructor() {
    this.detectedAPIs = {
      database: false,
      realtime: false,
      identity: false,
      collections: false
    };
  }

  /**
   * Process JavaScript to detect and replace WebSim APIs
   */
  processScript(code, filename = 'script.js') {
    const magic = new MagicString(code);
    let hasChanges = false;

    // 1. Detect WebSim Socket usage
    if (code.includes('WebsimSocket') || code.includes('websim')) {
      this.detectedAPIs.realtime = true;
      console.log(`[Detector] Found WebSim Socket usage in ${filename}`);
    }

    // 2. Detect Database operations
    const dbPatterns = [
      /\.hGetAll\(/g,
      /\.hSet\(/g,
      /\.hDel\(/g,
      /\.collection\(/g,
      /room\.db\./g
    ];

    for (const pattern of dbPatterns) {
      if (pattern.test(code)) {
        this.detectedAPIs.database = true;
        console.log(`[Detector] Found database usage in ${filename}`);
        break;
      }
    }

    // 3. Detect Realtime operations
    const realtimePatterns = [
      /\.updatePresence\(/g,
      /\.updateRoomState\(/g,
      /\.subscribePresence\(/g,
      /\.subscribeRoomState\(/g,
      /room\.send\(/g,
      /room\.peers/g
    ];

    for (const pattern of realtimePatterns) {
      if (pattern.test(code)) {
        this.detectedAPIs.realtime = true;
        console.log(`[Detector] Found realtime usage in ${filename}`);
        break;
      }
    }

    // 4. Detect Identity/Avatar usage
    const identityPatterns = [
      /room\.peers/g,
      /\.username/g,
      /\.avatarUrl/g,
      /images\.websim\.com\/avatar/g,
      /window\.websim\.getCurrentUser/g
    ];

    for (const pattern of identityPatterns) {
      if (pattern.test(code)) {
        this.detectedAPIs.identity = true;
        console.log(`[Detector] Found identity usage in ${filename}`);
        break;
      }
    }

    // 5. Replace avatar URLs
    const avatarRegex = /(['"`])https?:\/\/images\.websim\.com\/avatar\/[^'"`]+?\1/g;
    let match;
    while ((match = avatarRegex.exec(code)) !== null) {
      const replacement = `getUserAvatar(username)`;
      magic.overwrite(match.index, match.index + match[0].length, replacement);
      hasChanges = true;
    }

    // 6. Detect window.websim calls
    if (code.includes('window.websim')) {
      console.log(`[Detector] Found window.websim usage - will be polyfilled`);
    }

    return {
      code: hasChanges ? magic.toString() : code,
      detectedAPIs: this.detectedAPIs
    };
  }

  /**
   * Process HTML to inject Devvit bridge
   */
  processHTML(html, filename = 'index.html') {
    const { detectedAPIs } = this;

    const needsBridge = Object.values(detectedAPIs).some(v => v);

    if (!needsBridge) {
      console.log(`[Detector] No WebSim APIs detected in ${filename}`);
      return html;
    }

    console.log(`[Detector] WebSim APIs detected:`, detectedAPIs);
    console.log(`[Detector] Injecting Devvit bridge into ${filename}`);

    const bridgeScript = `<script type="module" src="./devvit-bridge-client.js"></script>`;

    if (html.includes('<head>')) {
      html = html.replace('<head>', `<head>\n    ${bridgeScript}`);
    } else {
      html = `${bridgeScript}\n${html}`;
    }

    return html;
  }

  /**
   * Get summary of detected APIs
   */
  getSummary() {
    return {
      ...this.detectedAPIs,
      needsDevvitBridge: Object.values(this.detectedAPIs).some(v => v)
    };
  }

  /**
   * Generate README section about API mapping
   */
  generateMigrationNotes() {
    const notes = [];

    if (this.detectedAPIs.database) {
      notes.push(`\n## Database Migration (WebSim → Redis)\n\nYour app uses WebSim's database features. These have been automatically mapped to Redis:\n\n- \\`room.collection(name).create(data)\\` → Redis hash storage\n- \\`room.collection(name).getList()\\` → Redis hash retrieval\n- All database operations are now server-side via Devvit\n\n**No code changes needed!** The bridge handles everything automatically.\n`);
    }

    if (this.detectedAPIs.realtime) {
      notes.push(`\n## Realtime Migration (WebSim → Reddit Realtime)\n\nYour app uses WebSim's realtime features. These have been mapped to Reddit Realtime:\n\n- \\`room.updatePresence(data)\\` → Reddit Realtime + Redis TTL storage\n- \\`room.updateRoomState(data)\\` → Reddit Realtime broadcast + Redis persistence\n- \\`room.subscribePresence(callback)\\` → Reddit Realtime subscription\n\n**No code changes needed!** The bridge maintains WebSim-compatible APIs.\n`);
    }

    if (this.detectedAPIs.identity) {
      notes.push(`\n## Identity Migration (WebSim → Reddit Users)\n\nYour app uses WebSim's identity system. This has been mapped to Reddit's user API:\n\n- \\`room.peers\\` → Reddit user objects with Snoovatars\n- \\`https://images.websim.com/avatar/*\\` → Reddit Snoovatar URLs via \\`getSnoovatarUrl()\\`\n- \\`window.websim.getCurrentUser()\\` → Reddit's \\`getCurrentUser()\\`\n\n**Avatars automatically use Reddit Snoovatars!** No CSP issues.\n`);
    }

    return notes.join('\n');
  }
}

export function detectWebSimAPIs(files) {
  const detector = new WebSimDetector();

  for (const [path, content] of Object.entries(files)) {
    if (typeof content !== 'string') continue;

    if (/\.js|mjs|jsx|tsx$/i.test(path)) {
      detector.processScript(content, path);
    } else if (path.endsWith('.html')) {
      detector.processHTML(content, path);
    }
  }

  return detector.getSummary();
}