import http from 'http';
import https from 'https';
import url from 'url';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { EdgeTTS } from 'node-edge-tts';

const host = 'localhost';
const port = 9001;

// Load .env file
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.substring(0, eqIdx).trim();
      const value = trimmed.substring(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
  }
}

const MIMO_API_KEY = process.env.MIMO_API_KEY || '';

const FORUM_CREDENTIALS = {
  username: process.env.FORUM_USERNAME || '',
  password: process.env.FORUM_PASSWORD || '',
};

const imageCache = new Map();
const IMAGE_CACHE_MAX = 200;
const IMAGE_CACHE_TTL = 30 * 60 * 1000;

const sessionCookies = new Map();

function getCookieString(hostname) {
  const cookies = sessionCookies.get(hostname);
  const parts = [];
  if (cookies) {
    for (const [name, value] of cookies) {
      if (name === 'B7Y9_2f85_mobile') continue;
      parts.push(value);
    }
  }
  parts.push('B7Y9_2f85_mobile=no');
  return parts.join('; ');
}

function getCookiesForUrl(targetUrl) {
  const parsedUrl = url.parse(targetUrl);
  const hostname = parsedUrl.hostname;
  const parts = [];

  const domainParts = hostname.split('.');
  for (let i = 0; i < domainParts.length - 1; i++) {
    const domain = domainParts.slice(i).join('.');
    const cookies = sessionCookies.get(domain);
    if (cookies) {
      for (const [name, value] of cookies) {
        if (name === 'B7Y9_2f85_mobile') continue;
        parts.push(value);
      }
    }
  }

  parts.push('B7Y9_2f85_mobile=no');
  return parts.join('; ');
}

function storeCookies(hostname, setCookieHeaders) {
  if (!setCookieHeaders) return;
  if (!sessionCookies.has(hostname)) {
    sessionCookies.set(hostname, new Map());
  }
  const cookieMap = sessionCookies.get(hostname);
  const arr = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders].filter(Boolean);
  for (const cookie of arr) {
    const nameValue = cookie.split(';')[0].trim();
    const eqIdx = nameValue.indexOf('=');
    if (eqIdx > 0) {
      const name = nameValue.substring(0, eqIdx).trim();
      const value = nameValue.substring(eqIdx + 1).trim();
      if (value === 'deleted' || value === '') {
        cookieMap.delete(name);
      } else {
        cookieMap.set(name, nameValue);
      }
    }
  }
}

function storeCookiesFromUrl(responseUrl, setCookieHeaders) {
  if (!setCookieHeaders) return;
  const parsedUrl = url.parse(responseUrl);
  storeCookies(parsedUrl.hostname, setCookieHeaders);
}

function hasLoginCookies() {
  const cookies = sessionCookies.get('stage1st.com');
  if (!cookies) return false;
  return cookies.has('B7Y9_2f85_auth');
}

async function httpGet(targetUrl, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = url.parse(targetUrl);
    const options = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: parsedUrl.path,
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        'Referer': 'https://stage1st.com/',
        'Cookie': getCookiesForUrl(targetUrl),
        ...extraHeaders,
      },
      rejectUnauthorized: false,
    };

    const requester = parsedUrl.protocol === 'https:' ? https : http;
    const req = requester.request(options, (res) => {
      storeCookiesFromUrl(targetUrl, res.headers['set-cookie']);
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function httpPost(targetUrl, postData, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = url.parse(targetUrl);
    const postBuffer = Buffer.isBuffer(postData) ? postData : Buffer.from(postData);
    const options = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: parsedUrl.path,
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        'Referer': 'https://stage1st.com/2b/',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': postBuffer.length,
        'Cookie': getCookiesForUrl(targetUrl),
        ...extraHeaders,
      },
      rejectUnauthorized: false,
    };

    const requester = parsedUrl.protocol === 'https:' ? https : http;
    const req = requester.request(options, (res) => {
      storeCookiesFromUrl(targetUrl, res.headers['set-cookie']);
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on('error', reject);
    req.write(postBuffer);
    req.end();
  });
}

async function loginToForum() {
  try {
    const loginPage = await httpGet('https://stage1st.com/2b/member.php?mod=logging&action=login');
    if (loginPage.statusCode !== 200) {
      console.log(`[login] Login page returned ${loginPage.statusCode}`);
      return false;
    }

    const html = loginPage.body.toString('utf-8');
    const formhashMatch = html.match(/name="formhash"\s+value="([^"]+)"/);
    const formhash = formhashMatch ? formhashMatch[1] : '';

    const postData = new URLSearchParams({
      formhash,
      referer: 'https://stage1st.com/2b/',
      loginfield: 'username',
      username: FORUM_CREDENTIALS.username,
      password: FORUM_CREDENTIALS.password,
      questionid: '0',
      answer: '',
    }).toString();

    const loginResult = await httpPost(
      'https://stage1st.com/2b/member.php?mod=logging&action=login&loginsubmit=yes&handlekey=login&inajax=1',
      postData,
    );

    const loggedIn = hasLoginCookies();
    if (loggedIn) {
      console.log('[login] Forum login successful');
    } else {
      console.log(`[login] Login may have failed (status ${loginResult.statusCode})`);
    }
    return loggedIn;
  } catch (err) {
    console.error('[login] Error:', err.message);
    return false;
  }
}

async function fetchImageDirect(imageUrl) {
  const cookieStr = getCookiesForUrl(imageUrl);
  if (!cookieStr || !cookieStr.includes('auth')) {
    throw new Error('No login cookies');
  }

  return new Promise((resolve, reject) => {
    const parsedUrl = url.parse(imageUrl);
    const options = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: parsedUrl.path,
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        'Referer': 'https://stage1st.com/',
        'Cookie': cookieStr,
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Sec-Fetch-Dest': 'image',
        'Sec-Fetch-Mode': 'no-cors',
        'Sec-Fetch-Site': 'same-site',
      },
      rejectUnauthorized: false,
    };

    const requester = parsedUrl.protocol === 'https:' ? https : http;
    const req = requester.request(options, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        const location = res.headers['location'];
        if (location) {
          const redirectUrl = location.startsWith('http') ? location : `${parsedUrl.protocol}//${parsedUrl.host}${location}`;
          fetchImageDirect(redirectUrl).then(resolve).catch(reject);
          return;
        }
      }

      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }

      const contentType = res.headers['content-type'] || 'image/jpeg';
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        if (buffer.length > 0 && buffer[0] === 0x3C) {
          reject(new Error('CDN returned HTML'));
          return;
        }
        resolve({ buffer, contentType });
      });
    });

    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.end();
  });
}

let loginPromise = null;

async function ensureLogin() {
  if (hasLoginCookies()) return true;
  if (loginPromise) return loginPromise;
  loginPromise = loginToForum().finally(() => { loginPromise = null; });
  return loginPromise;
}

async function fetchImage(imageUrl) {
  const cached = imageCache.get(imageUrl);
  if (cached && Date.now() - cached.time < IMAGE_CACHE_TTL) {
    return cached.data;
  }

  let result;
  try {
    result = await fetchImageDirect(imageUrl);
  } catch (directErr) {
    const needsRelogin = directErr.message.includes('403')
      || directErr.message.includes('No login cookies')
      || directErr.message.includes('CDN returned HTML');

    if (needsRelogin) {
      console.log('[image] Cookie may be invalid, re-logging in...');
      const relogged = await ensureLogin();
      if (relogged) {
        result = await fetchImageDirect(imageUrl);
      } else {
        throw new Error('Login failed, cannot fetch image');
      }
    } else {
      throw directErr;
    }
  }

  imageCache.set(imageUrl, { data: result, time: Date.now() });
  if (imageCache.size > IMAGE_CACHE_MAX) {
    const oldest = [...imageCache.entries()].sort((a, b) => a[1].time - b[1].time);
    for (let i = 0; i < oldest.length / 2; i++) {
      imageCache.delete(oldest[i][0]);
    }
  }

  return result;
}

http.createServer(function (clientReq, clientRes) {
  const requestOrigin = clientReq.headers.origin || '*';

  if (clientReq.method === 'POST' && clientReq.url === '/api/mimo-tts') {
    let body = '';
    clientReq.on('data', chunk => { body += chunk; });
    clientReq.on('end', async () => {
      try {
        const { text, voice, style } = JSON.parse(body);
        if (!text) throw new Error('Missing text field');
        if (!MIMO_API_KEY) throw new Error('MIMO_API_KEY not configured');

        const messages = [];
        if (style) {
          messages.push({ role: 'user', content: style });
        }
        messages.push({ role: 'assistant', content: text });

        const mimoBody = JSON.stringify({
          model: 'mimo-v2.5-tts',
          messages,
          audio: {
            format: 'wav',
            voice: voice || '冰糖',
          },
        });

        const mimoReq = https.request({
          hostname: 'api.xiaomimimo.com',
          port: 443,
          path: '/v1/chat/completions',
          method: 'POST',
          headers: {
            'api-key': MIMO_API_KEY,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(mimoBody),
          },
          rejectUnauthorized: false,
        }, (mimoRes) => {
          const chunks = [];
          mimoRes.on('data', chunk => chunks.push(chunk));
          mimoRes.on('end', () => {
            const responseBody = Buffer.concat(chunks).toString('utf-8');

            if (mimoRes.statusCode !== 200) {
              console.error('MiMo TTS API error:', mimoRes.statusCode, responseBody);
              clientRes.writeHead(mimoRes.statusCode || 500, {
                'Access-Control-Allow-Origin': requestOrigin,
                'Content-Type': 'application/json',
              });
              clientRes.end(JSON.stringify({ error: `MiMo API error: ${mimoRes.statusCode}` }));
              return;
            }

            try {
              const parsed = JSON.parse(responseBody);
              const audioData = parsed.choices?.[0]?.message?.audio?.data;
              if (!audioData) throw new Error('No audio data in response');

              const audioBuffer = Buffer.from(audioData, 'base64');
              clientRes.writeHead(200, {
                'Access-Control-Allow-Origin': requestOrigin,
                'Content-Type': 'audio/wav',
                'Content-Length': audioBuffer.length,
              });
              clientRes.end(audioBuffer);
            } catch (parseErr) {
              console.error('MiMo TTS response parse error:', parseErr.message);
              clientRes.writeHead(500, {
                'Access-Control-Allow-Origin': requestOrigin,
                'Content-Type': 'application/json',
              });
              clientRes.end(JSON.stringify({ error: 'Failed to parse MiMo TTS response' }));
            }
          });
        });

        mimoReq.on('error', (err) => {
          console.error('MiMo TTS request error:', err.message);
          clientRes.writeHead(500, {
            'Access-Control-Allow-Origin': requestOrigin,
            'Content-Type': 'application/json',
          });
          clientRes.end(JSON.stringify({ error: err.message }));
        });

        mimoReq.write(mimoBody);
        mimoReq.end();
      } catch (err) {
        console.error('MiMo TTS error:', err.message);
        clientRes.writeHead(500, { 'Access-Control-Allow-Origin': requestOrigin, 'Content-Type': 'application/json' });
        clientRes.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  if (clientReq.method === 'POST' && clientReq.url === '/api/tts') {
    let body = '';
    clientReq.on('data', chunk => { body += chunk; });
    clientReq.on('end', async () => {
      try {
        const { text, voice } = JSON.parse(body);
        if (!text) throw new Error('Missing text field');

        const tmpFile = path.join(os.tmpdir(), `tts-${Date.now()}.mp3`);
        const tts = new EdgeTTS({ voice: voice || 'zh-CN-XiaoxiaoNeural' });
        await tts.ttsPromise(text, tmpFile);
        const audioBuffer = fs.readFileSync(tmpFile);
        fs.unlink(tmpFile, () => {});
        if (audioBuffer.length === 0) {
          throw new Error('Edge TTS returned empty audio');
        }

        clientRes.writeHead(200, {
          'Access-Control-Allow-Origin': requestOrigin,
          'Content-Type': 'audio/mpeg',
          'Content-Length': audioBuffer.length,
        });
        clientRes.end(audioBuffer);
      } catch (err) {
        console.error('TTS error:', err.message);
        clientRes.writeHead(500, { 'Access-Control-Allow-Origin': requestOrigin, 'Content-Type': 'application/json' });
        clientRes.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  if (clientReq.method === 'GET' && clientReq.url.startsWith('/api/image')) {
    const parsedImgUrl = new URL(clientReq.url, `http://${host}:${port}`);
    const imgUrl = parsedImgUrl.searchParams.get('url');
    if (!imgUrl) {
      clientRes.writeHead(400, { 'Access-Control-Allow-Origin': requestOrigin, 'Content-Type': 'text/plain' });
      clientRes.end('Missing url parameter');
      return;
    }

    (async () => {
      try {
        const { buffer, contentType } = await fetchImage(imgUrl);
        clientRes.writeHead(200, {
          'Access-Control-Allow-Origin': requestOrigin,
          'Content-Type': contentType,
          'Content-Length': buffer.length,
          'Cache-Control': 'public, max-age=1800',
        });
        clientRes.end(buffer);
      } catch (err) {
        console.error('[image] Proxy error:', err.message);
        clientRes.writeHead(502, { 'Access-Control-Allow-Origin': requestOrigin, 'Content-Type': 'text/plain' });
        clientRes.end('Image fetch failed: ' + err.message);
      }
    })();
    return;
  }

  if (clientReq.method === 'OPTIONS') {
    clientRes.writeHead(200, {
      'Access-Control-Allow-Origin': requestOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PUT, DELETE',
      'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept, X-S1Reader-Cookie',
      'Access-Control-Max-Age': '86400',
      'Access-Control-Allow-Credentials': 'true'
    });
    clientRes.end();
    return;
  }

  const targetUrlStr = clientReq.url.slice(1);

  if (!targetUrlStr || !targetUrlStr.startsWith('http')) {
    clientRes.writeHead(400, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/plain' });
    clientRes.end('Invalid request. Usage: GET /https://example.com');
    return;
  }

  const parsedUrl = url.parse(targetUrlStr);
  const hostname = parsedUrl.hostname;

  const isLoginPost = clientReq.method === 'POST' &&
    (targetUrlStr.includes('mod=logging') && targetUrlStr.includes('action=login'));

  const filteredHeaders = { ...clientReq.headers };
  const persistedCookie = filteredHeaders['x-s1reader-cookie'];
  delete filteredHeaders['origin'];
  delete filteredHeaders['referer'];
  delete filteredHeaders['x-s1reader-cookie'];
  delete filteredHeaders['sec-fetch-dest'];
  delete filteredHeaders['sec-fetch-mode'];
  delete filteredHeaders['sec-fetch-site'];
  delete filteredHeaders['sec-fetch-user'];
  delete filteredHeaders['sec-ch-ua'];
  delete filteredHeaders['sec-ch-ua-mobile'];
  delete filteredHeaders['sec-ch-ua-platform'];
  filteredHeaders.host = parsedUrl.host;
  filteredHeaders.referer = 'https://stage1st.com/';
  filteredHeaders['user-agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

  const isLoginGet = clientReq.method === 'GET' &&
    (targetUrlStr.includes('mod=logging') && targetUrlStr.includes('action=login'));

  if (!isLoginGet) {
    const storedCookieStr = getCookiesForUrl(targetUrlStr);
    const persistedCookieStr = Array.isArray(persistedCookie)
      ? persistedCookie.join('; ')
      : persistedCookie;
    if (persistedCookieStr) {
      const clientCookie = filteredHeaders.cookie || '';
      filteredHeaders.cookie = clientCookie
        ? `${clientCookie}; ${persistedCookieStr}`
        : persistedCookieStr;
    }
    if (storedCookieStr) {
      const clientCookie = filteredHeaders.cookie || '';
      filteredHeaders.cookie = clientCookie
        ? `${clientCookie}; ${storedCookieStr}`
        : storedCookieStr;
    }
  }

  const options = {
    protocol: parsedUrl.protocol,
    hostname: parsedUrl.hostname,
    port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
    path: parsedUrl.path,
    method: clientReq.method,
    headers: filteredHeaders,
    rejectUnauthorized: false,
  };

  const requester = parsedUrl.protocol === 'https:' ? https : http;

  const proxyReq = requester.request(options, function (upstreamRes) {
    if (upstreamRes.headers['set-cookie']) {
      storeCookies(hostname, upstreamRes.headers['set-cookie']);
    }

    for (const [key, value] of Object.entries(upstreamRes.headers)) {
      clientRes.setHeader(key, value);
    }

    clientRes.setHeader('Access-Control-Allow-Origin', requestOrigin);
    clientRes.setHeader('Access-Control-Allow-Credentials', 'true');
    const exposedHeaders = new Set([...Object.keys(upstreamRes.headers)]);
    exposedHeaders.add('set-cookie');
    clientRes.setHeader('Access-Control-Expose-Headers', Array.from(exposedHeaders).join(', '));

    const statusCode = upstreamRes.statusCode || 200;
    clientRes.writeHead(statusCode);

    if (isLoginPost) {
      const setCookieHeader = upstreamRes.headers['set-cookie'];
      const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader].filter(Boolean);

      const chunks = [];
      upstreamRes.on('data', (chunk) => chunks.push(chunk));
      upstreamRes.on('end', () => {
        const originalBody = Buffer.concat(chunks).toString('utf8');
        clientRes.end(JSON.stringify({ success: true, cookies, data: originalBody }));
      });
      upstreamRes.on('error', (err) => {
        clientRes.end(JSON.stringify({ success: false, error: err.message }));
      });
    } else {
      upstreamRes.pipe(clientRes, { end: true });
    }
  });

  proxyReq.on('error', function (err) {
    console.error('Proxy error:', err.message);
    clientRes.writeHead(500, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/plain' });
    clientRes.end('Proxy error: ' + err.message);
  });

  clientReq.pipe(proxyReq, { end: true });
}).listen(port, '0.0.0.0', async () => {
  console.log(`Proxy running at http://0.0.0.0:${port}`);

  const loggedIn = await loginToForum();
  if (loggedIn) {
    console.log('Image proxy ready (logged in)');
  } else {
    console.log('Image proxy: login failed, will retry on first image request');
  }
});
