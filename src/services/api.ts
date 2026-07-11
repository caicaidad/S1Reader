import axios from 'axios';
import * as cheerio from 'cheerio';
import { Capacitor, CapacitorCookies, CapacitorHttp } from '@capacitor/core';
import type { ForumCategory, Thread, ThreadData } from '../types';
import { parseForumIndex, parseThreadList, parseThread } from './parser';

const FORUM_BASE_URL = (import.meta.env.VITE_FORUM_BASE_URL || 'https://stage1st.com/2b').replace(/\/$/, '');
const CORS_PROXY_URL = (import.meta.env.VITE_CORS_PROXY_URL || 'http://localhost:9001/').replace(/\/?$/, '/');
const FORUM_ORIGIN = new URL(FORUM_BASE_URL).origin;
const IS_NATIVE_APP = ['android', 'ios'].includes(Capacitor.getPlatform());
const NATIVE_PROXY_URL = '';
const IMAGE_PROXY_URL = `${CORS_PROXY_URL}api/image`;
const NATIVE_COOKIE_URLS = [
  `${FORUM_ORIGIN}/`,
  'https://img.stage1st.com/',
  'https://avatar.stage1st.com/',
];
const LOGIN_DEBUG_SERVER_URLS = [
  'http://10.0.2.2:7780/event',
  'http://100.72.112.191:7780/event',
] as const;
const LOGIN_DEBUG_SESSION_ID = 'login-hang';
const LOGIN_DEBUG_RUN_ID = 'pre-fix';
const REPLY_QUOTE_TEXT_LIMIT = 64;
const DEFAULT_REQUEST_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  'Referer': 'https://stage1st.com/',
} as const;
const NATIVE_REQUEST_TIMEOUT_MS = 18000;
let authCookies: Record<string, string> = {};

export function setAuthCookies(cookies: Record<string, string> | null | undefined) {
  authCookies = cookies ? { ...cookies } : {};
}

function getRequestCookies(cookies?: Record<string, string>) {
  return cookies ?? (Object.keys(authCookies).length > 0 ? authCookies : undefined);
}

function reportLoginDebug(
  hypothesisId: 'A' | 'B' | 'C' | 'D' | 'E',
  location: string,
  msg: string,
  data: Record<string, unknown> = {},
) {
  if (!IS_NATIVE_APP) return;

  const payload = {
    sessionId: LOGIN_DEBUG_SESSION_ID,
    runId: LOGIN_DEBUG_RUN_ID,
    hypothesisId,
    location,
    msg: `[DEBUG] ${msg}`,
    data,
    ts: Date.now(),
  };

  LOGIN_DEBUG_SERVER_URLS.forEach((url) => {
    void CapacitorHttp.request({
      method: 'POST',
      url,
      headers: {
        'Content-Type': 'application/json',
      },
      data: payload,
      connectTimeout: 2000,
      readTimeout: 2000,
    }).catch(() => {});
  });
}

async function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function ensureNativeBaseCookies() {
  if (!IS_NATIVE_APP) return;
  await Promise.all(
    NATIVE_COOKIE_URLS.map((cookieUrl) =>
      CapacitorCookies.setCookie({
        url: cookieUrl,
        key: 'B7Y9_2f85_mobile',
        value: 'no',
        path: '/',
      })
    )
  );
}

async function syncNativeCookiesToImageHosts() {
  if (!IS_NATIVE_APP) return;
  const cookies = await CapacitorCookies.getCookies({ url: `${FORUM_ORIGIN}/` });
  const entries = Object.entries(cookies);
  if (entries.length === 0) return;

  await Promise.all(
    NATIVE_COOKIE_URLS.flatMap((cookieUrl) =>
      entries.map(([key, value]) =>
        CapacitorCookies.setCookie({
          url: cookieUrl,
          key,
          value,
          path: '/',
        })
      )
    )
  );
}

async function nativeRequest(
  method: 'GET' | 'POST',
  url: string,
  data?: string,
  extraHeaders?: Record<string, string>,
) {
  await ensureNativeBaseCookies();
  const proxiedUrl = NATIVE_PROXY_URL ? `${NATIVE_PROXY_URL}${url}` : url;
  // #region debug-point B:native-request-start
  reportLoginDebug('B', 'api.ts:nativeRequest:start', 'Native request start', {
    method,
    url: proxiedUrl,
  });
  // #endregion
  try {
    const response = await withHardTimeout(
      CapacitorHttp.request({
        method,
        url: proxiedUrl,
        headers: {
          ...DEFAULT_REQUEST_HEADERS,
          ...extraHeaders,
        },
        data,
        responseType: 'text',
        connectTimeout: 15000,
        readTimeout: 15000,
      }),
      NATIVE_REQUEST_TIMEOUT_MS,
      `Native request timed out after ${NATIVE_REQUEST_TIMEOUT_MS}ms`,
    );
    // #region debug-point B:native-request-success
    reportLoginDebug('B', 'api.ts:nativeRequest:success', 'Native request success', {
      method,
      url: proxiedUrl,
      status: response.status,
      dataType: typeof response.data,
      dataLength: typeof response.data === 'string' ? response.data.length : undefined,
    });
    // #endregion
    return response;
  } catch (error) {
    // #region debug-point B:native-request-error
    reportLoginDebug('B', 'api.ts:nativeRequest:error', 'Native request failed', {
      method,
      url: proxiedUrl,
      error: error instanceof Error ? error.message : String(error),
    });
    // #endregion
    throw error;
  }
}

function unwrapInajaxPayload(text: string): string {
  const cdataMatch = text.match(/<root><!\[CDATA\[([\s\S]*?)\]\]><\/root>/i);
  if (cdataMatch) {
    return cdataMatch[1];
  }
  return text;
}

export function getProxiedUrl(url: string): string {
  const fullUrl = url.startsWith('http') ? url : `${FORUM_BASE_URL}/${url}`;
  if (IS_NATIVE_APP) {
    return fullUrl;
  }
  return `${CORS_PROXY_URL}${fullUrl}`;
}

export async function fetchHtml(url: string, cookies?: Record<string, string>): Promise<string> {
  const fullUrl = url.startsWith('http') ? url : `${FORUM_BASE_URL}/${url}`;
  const requestCookies = getRequestCookies(cookies);

  try {
    if (IS_NATIVE_APP) {
      const nativeResponse = await nativeRequest(
        'GET',
        fullUrl,
        undefined,
        requestCookies
          ? {
              Cookie: Object.entries(requestCookies)
                .map(([key, value]) => `${key}=${value}`)
                .join('; '),
            }
          : undefined,
      );
      return typeof nativeResponse.data === 'string'
        ? nativeResponse.data
        : JSON.stringify(nativeResponse.data);
    }

    const proxiedUrl = getProxiedUrl(url);
    const config: Record<string, unknown> = {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      } as Record<string, string>,
      withCredentials: true,
    };
    if (requestCookies) {
      const cookieString = Object.entries(requestCookies)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
      (config.headers as Record<string, string>)['X-S1Reader-Cookie'] = cookieString;
    }

    const response = await axios.get(proxiedUrl, config);
    return response.data;
  } catch (error) {
    console.error('Fetch error:', error);
    throw new Error(IS_NATIVE_APP ? '请求论坛内容失败。请确保代理(proxy)已启动。' : 'Failed to fetch content. The CORS proxy may be unavailable.');
  }
}

export interface LoginResult {
  success: boolean;
  cookies: Record<string, string>;
  message?: string;
  needSeccode?: boolean;
  seccodeHash?: string;
  seccodeImageSrc?: string;
  formhash?: string;
  loginhash?: string;
}

async function fetchLoginPage(): Promise<{ formhash: string; loginhash: string; needSeccode: boolean; seccodeHash: string; seccodeUpdate: string }> {
  const loginPageUrl = `${FORUM_BASE_URL}/member.php?mod=logging&action=login&infloat=yes&handlekey=login&inajax=1&ajaxtarget=fwin_content_login`;
  let html = '';
  // #region debug-point B:fetch-login-page-start
  reportLoginDebug('B', 'api.ts:fetchLoginPage:start', 'Fetch login page start', {
    loginPageUrl,
    native: IS_NATIVE_APP,
  });
  // #endregion

  if (IS_NATIVE_APP) {
    const response = await nativeRequest('GET', loginPageUrl, undefined, {
      Referer: `${FORUM_BASE_URL}/forum.php`,
    });
    html = typeof response.data === 'string' ? response.data : String(response.data);
    html = unwrapInajaxPayload(html);
  } else {
    const proxiedUrl = getProxiedUrl(loginPageUrl);
    const response = await axios.get(proxiedUrl, {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
      withCredentials: true,
    });

    html = typeof response.data === 'string' ? response.data : String(response.data);
    if (typeof response.data === 'object' && response.data !== null && 'data' in (response.data as object)) {
      html = String((response.data as Record<string, string>).data);
    }
  }

  const $ = cheerio.load(html);

  const formhash = String($('input[name="formhash"]').val() || '');
  const loginhashMatch = html.match(/loginhash[=:]\s*['"]?([A-Za-z0-9]+)/);
  const loginhash = loginhashMatch ? loginhashMatch[1] : '';

  let needSeccode = false;
  let seccodeHash = '';
  const seccodeUpdate = '';

  const seccodeScriptMatch = html.match(/updateseccode\(\s*['"]([^'"]+)['"]/);
  if (seccodeScriptMatch) {
    needSeccode = true;
    seccodeHash = seccodeScriptMatch[1];
  }

  if (!needSeccode) {
    const seccodeInput = $('input[name="seccodehash"]');
    if (seccodeInput.length > 0) {
      needSeccode = true;
      seccodeHash = String(seccodeInput.val() || '');
    }
  }

  // #region debug-point C:fetch-login-page-parsed
  reportLoginDebug('C', 'api.ts:fetchLoginPage:parsed', 'Login page parsed', {
    formhash: !!formhash,
    loginhash: !!loginhash,
    needSeccode,
    seccodeHash: !!seccodeHash,
    htmlLength: html.length,
  });
  // #endregion
  console.log('Login page parsed:', { formhash, loginhash, needSeccode, seccodeHash });

  return { formhash, loginhash, needSeccode, seccodeHash, seccodeUpdate };
}

export async function fetchSeccodeImage(seccodeHash: string): Promise<string> {
  const updateUrl = `${FORUM_BASE_URL}/misc.php?mod=seccode&action=update&idhash=${seccodeHash}&modid=member::logging&${Date.now()}`;
  let text = '';

  if (IS_NATIVE_APP) {
    const response = await nativeRequest('GET', updateUrl);
    text = typeof response.data === 'string' ? response.data : String(response.data);
  } else {
    const proxiedUrl = getProxiedUrl(updateUrl);
    const response = await axios.get(proxiedUrl, {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
      withCredentials: true,
    });

    text = typeof response.data === 'string' ? response.data : String(response.data);
    if (typeof response.data === 'object' && response.data !== null && 'data' in (response.data as object)) {
      text = String((response.data as Record<string, string>).data);
    }
  }

  const updateMatch = text.match(/update=(\d+)/);
  const update = updateMatch ? updateMatch[1] : '';

  const imageUrl = `${FORUM_BASE_URL}/misc.php?mod=seccode&update=${update}&idhash=${seccodeHash}`;
  if (IS_NATIVE_APP) {
    await syncNativeCookiesToImageHosts();
    return imageUrl;
  }
  return getProxiedUrl(imageUrl);
}

export async function login(
  username: string,
  password: string,
  seccodeVerify?: string,
  loginMeta?: { formhash: string; loginhash: string; seccodeHash: string }
): Promise<LoginResult> {
  try {
    const attemptId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // #region debug-point A:login-start
    reportLoginDebug('A', 'api.ts:login:start', 'Login start', {
      attemptId,
      usernameLength: username.length,
      hasSeccodeVerify: !!seccodeVerify,
      hasLoginMeta: !!loginMeta,
      native: IS_NATIVE_APP,
    });
    // #endregion
    let formhash = '';
    let loginhash = '';
    let seccodeHash = '';

    if (loginMeta) {
      formhash = loginMeta.formhash;
      loginhash = loginMeta.loginhash;
      seccodeHash = loginMeta.seccodeHash;
    } else {
      const loginPageInfo = await fetchLoginPage();
      formhash = loginPageInfo.formhash;
      loginhash = loginPageInfo.loginhash;
      seccodeHash = loginPageInfo.seccodeHash;

      if (loginPageInfo.needSeccode && !seccodeVerify) {
        // #region debug-point C:login-need-seccode
        reportLoginDebug('C', 'api.ts:login:needSeccode', 'Login requires seccode', {
          attemptId,
          hasSeccodeHash: !!seccodeHash,
        });
        // #endregion
        const seccodeImageSrc = await fetchSeccodeImage(seccodeHash);

        return {
          success: false,
          cookies: {},
          needSeccode: true,
          seccodeHash,
          seccodeImageSrc,
          formhash,
          loginhash,
          message: '请输入验证码',
        };
      }
    }

    if (!formhash) {
      return {
        success: false,
        cookies: {},
        message: '无法获取 formhash，请检查网络连接或代理是否正常运行。',
      };
    }

    const loginUrl = `${FORUM_BASE_URL}/member.php?mod=logging&action=login&loginsubmit=yes&handlekey=login${loginhash ? '&loginhash=' + loginhash : ''}&inajax=1`;

    const params = new URLSearchParams();
    params.append('formhash', formhash);
    params.append('referer', `${FORUM_BASE_URL}/forum.php`);
    params.append('loginfield', 'username');
    params.append('username', username);
    params.append('password', password);
    params.append('questionid', '0');
    params.append('answer', '');
    params.append('cookietime', '315360000');

    if (seccodeHash && seccodeVerify) {
      params.append('seccodehash', seccodeHash);
      params.append('seccodemodid', 'member::logging');
      params.append('seccodeverify', seccodeVerify);
    }

    const cookies: Record<string, string> = {};
    let responseData: unknown;
    let responseBodyText = '';

    if (IS_NATIVE_APP) {
      // #region debug-point B:login-submit-start
      reportLoginDebug('B', 'api.ts:login:submit:start', 'Native login submit start', {
        attemptId,
        loginUrl,
        hasSeccodeHash: !!seccodeHash,
        hasSeccodeVerify: !!seccodeVerify,
      });
      // #endregion
      const response = await nativeRequest('POST', loginUrl, params.toString(), {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': `${FORUM_BASE_URL}/forum.php`,
      });
      responseData = response.data;
      responseBodyText = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
      // #region debug-point B:login-submit-success
      reportLoginDebug('B', 'api.ts:login:submit:success', 'Native login submit response received', {
        attemptId,
        responseLength: responseBodyText.length,
      });
      // #endregion

      const nativeCookies = await CapacitorCookies.getCookies({ url: `${FORUM_ORIGIN}/` });
      Object.assign(cookies, nativeCookies);
      await syncNativeCookiesToImageHosts();
    } else {
      const proxiedUrl = getProxiedUrl(loginUrl);
      const response = await axios.post(proxiedUrl, params, {
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        withCredentials: true,
      });

      console.log('Login response headers:', Object.keys(response.headers));

      let setCookieHeaders: string[] | string | undefined;
      for (const key of Object.keys(response.headers)) {
        if (key.toLowerCase() === 'set-cookie') {
          setCookieHeaders = response.headers[key];
          break;
        }
      }

      responseData = response.data;

      if (typeof responseData === 'object' && responseData !== null && 'cookies' in (responseData as object)) {
        const parsed = responseData as { cookies: string[]; data: string; success: boolean };
        console.log('Found wrapped response with', parsed.cookies.length, 'cookies in body (auto-parsed JSON)');
        if (Array.isArray(parsed.cookies)) {
          parsed.cookies.forEach((cookie: string) => {
            const [nameValue] = cookie.split(';');
            const eqIndex = nameValue.indexOf('=');
            const name = nameValue.substring(0, eqIndex);
            const value = nameValue.substring(eqIndex + 1);
            cookies[name] = value;
            console.log('Extracted cookie from body:', name);
          });
        }
        responseBodyText = parsed.data || '';
      } else if (typeof responseData === 'string') {
        responseBodyText = responseData;
        try {
          const parsed = JSON.parse(responseData);
          if (parsed.cookies) {
            console.log('Found wrapped response with', parsed.cookies.length, 'cookies in body');
            if (Array.isArray(parsed.cookies)) {
              parsed.cookies.forEach((cookie: string) => {
                const [nameValue] = cookie.split(';');
                const eqIndex = nameValue.indexOf('=');
                const name = nameValue.substring(0, eqIndex);
                const value = nameValue.substring(eqIndex + 1);
                cookies[name] = value;
                console.log('Extracted cookie from body:', name);
              });
            }
            responseBodyText = parsed.data || '';
            responseData = parsed.data;
          }
        } catch {
          // Not JSON, use as-is
        }
      }

      if (setCookieHeaders) {
        if (!Array.isArray(setCookieHeaders)) {
          setCookieHeaders = [setCookieHeaders];
        }
        setCookieHeaders.forEach((cookie: string) => {
          const [nameValue] = cookie.split(';');
          const eqIndex = nameValue.indexOf('=');
          const name = nameValue.substring(0, eqIndex);
          const value = nameValue.substring(eqIndex + 1);
          cookies[name] = value;
          console.log('Extracted cookie from header:', name);
        });
      }
    }

    const loginFailedMatch = responseBodyText.match(/登录失败/);
    if (loginFailedMatch) {
      const failMsgMatch = responseBodyText.match(/<!\[CDATA\[(.*?)\]\]>/);
      const failMsg = failMsgMatch ? failMsgMatch[1].replace(/<.*?>/g, '').trim() : '登录失败，请检查用户名和密码。';
      return {
        success: false,
        cookies,
        formhash,
        loginhash,
        seccodeHash,
        message: failMsg,
      };
    }

    const hasAuthCookie = Object.keys(cookies).some(key =>
      key.includes('salt') || key.includes('auth') || key.includes('sid') || key.includes('memberid')
    );

    if (Object.keys(cookies).length > 0 && hasAuthCookie) {
      // #region debug-point D:login-success-auth-cookie
      reportLoginDebug('D', 'api.ts:login:success', 'Login success with auth cookie', {
        attemptId,
        cookieCount: Object.keys(cookies).length,
      });
      // #endregion
      return {
        success: true,
        cookies,
      };
    }

    if (Object.keys(cookies).length > 0) {
      // #region debug-point D:login-success-cookie-only
      reportLoginDebug('D', 'api.ts:login:success', 'Login success with non-auth cookies', {
        attemptId,
        cookieCount: Object.keys(cookies).length,
      });
      // #endregion
      return {
        success: true,
        cookies,
      };
    }

    const welcomeMatch = responseBodyText.match(/欢迎您回来|succeed|登录成功/);
    if (welcomeMatch) {
      // #region debug-point D:login-success-message
      reportLoginDebug('D', 'api.ts:login:success', 'Login success by welcome message', {
        attemptId,
      });
      // #endregion
      return {
        success: true,
        cookies,
      };
    }

    // #region debug-point E:login-failed-no-cookie
    reportLoginDebug('E', 'api.ts:login:failed', 'Login failed without auth signal', {
      attemptId,
      responseLength: responseBodyText.length,
    });
    // #endregion
    return {
      success: false,
      cookies: {},
      formhash,
      loginhash,
      seccodeHash,
      message: '登录失败，未获取到认证 Cookie。请检查用户名和密码。',
    };
  } catch (error) {
    // #region debug-point E:login-catch
    reportLoginDebug('E', 'api.ts:login:catch', 'Login threw exception', {
      error: error instanceof Error ? error.message : String(error),
      native: IS_NATIVE_APP,
    });
    // #endregion
    console.error('Login error:', error);
    if (!IS_NATIVE_APP && axios.isAxiosError(error) && error.code === 'ERR_NETWORK') {
      return {
        success: false,
        cookies: {},
        message: '网络错误：无法连接到代理服务器。请确保代理（proxy.mjs）已启动（端口 9001）。',
      };
    }
    return {
      success: false,
      cookies: {},
      message: IS_NATIVE_APP ? '网络错误，请检查手机网络连接。' : '网络错误，请检查代理是否正常运行。',
    };
  }
}

export { reportLoginDebug };

export interface SubmitThreadReplyOptions {
  threadId: string;
  message: string;
  quote?: {
    postId: string;
    author: string;
    postTime: string;
    text: string;
  };
}

export interface SubmitThreadReplyResult {
  success: boolean;
  message?: string;
}

export interface ForumSmilie {
  id: string;
  code: string;
  src: string;
  width: number;
  height: number;
}

export interface ForumSmilieCategory {
  id: string;
  name: string;
  folder: string;
  smilies: ForumSmilie[];
}

function unwrapResponseText(data: unknown): string {
  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data);
      if (parsed && typeof parsed === 'object' && 'data' in parsed) {
        return String((parsed as Record<string, unknown>).data ?? '');
      }
    } catch {
      // Use the original string when it is not a JSON wrapper.
    }
    return data;
  }

  if (data && typeof data === 'object' && 'data' in data) {
    return String((data as Record<string, unknown>).data ?? '');
  }

  return data == null ? '' : String(data);
}

export async function loadForumSmilies(): Promise<ForumSmilieCategory[]> {
  const js = await fetchHtml(`${FORUM_BASE_URL}/data/cache/common_smilies_var.js?AUc`);
  const preferredFolders = ['face2017', 'carton2017', 'animal2017', 'device2017', 'goose2017', 'bundam2017'];
  const typeById = new Map<string, { name: string; folder: string }>();
  const typeRegex = /smilies_type\['_?(\d+)'\]\s*=\s*\['([^']*)',\s*'([^']*)'\]/g;
  let typeMatch: RegExpExecArray | null;

  while ((typeMatch = typeRegex.exec(js))) {
    const [, id, name, folder] = typeMatch;
    if (preferredFolders.includes(folder)) {
      typeById.set(id, { name, folder });
    }
  }

  const categoryMap = new Map<string, ForumSmilieCategory>();
  for (const [id, type] of typeById) {
    categoryMap.set(id, {
      id,
      name: type.name,
      folder: type.folder,
      smilies: [],
    });
  }

  const pageRegex = /smilies_array\[(\d+)\]\[(\d+)\]\s*=\s*(\[\[[\s\S]*?\]\]);/g;
  let pageMatch: RegExpExecArray | null;
  while ((pageMatch = pageRegex.exec(js))) {
    const [, typeId] = pageMatch;
    const category = categoryMap.get(typeId);
    if (!category) continue;

    const entries = pageMatch[3];
    const entryRegex = /\['([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)'\]/g;
    let entryMatch: RegExpExecArray | null;
    while ((entryMatch = entryRegex.exec(entries))) {
      const [, id, code, file, width, height] = entryMatch;
      if (!id || !code || !file) continue;
      const fullSrc = `https://static.stage1st.com/image/smiley/${category.folder}/${file}`;
      category.smilies.push({
        id,
        code,
        src: getProxiedImageUrl(fullSrc),
        width: Number(width) || 20,
        height: Number(height) || 20,
      });
    }
  }

  return preferredFolders
    .map((folder) => Array.from(categoryMap.values()).find((category) => category.folder === folder))
    .filter((category): category is ForumSmilieCategory => !!category && category.smilies.length > 0);
}

function stripHtmlText(html: string): string {
  return cheerio.load(html).text().replace(/\s+/g, ' ').trim();
}

function parseReplyMeta(html: string): { formhash: string; fid: string } {
  const $ = cheerio.load(html);
  const formhash =
    String($('input[name="formhash"]').first().val() || '') ||
    html.match(/formhash[=:]\s*['"]?([A-Za-z0-9]+)/i)?.[1] ||
    '';

  const fastpostAction = $('#fastpostform').attr('action') || $('form[action*="action=reply"]').first().attr('action') || '';
  const fid =
    fastpostAction.match(/[?&]fid=(\d+)/)?.[1] ||
    String($('input[name="fid"]').first().val() || '') ||
    html.match(/[?&]fid=(\d+)/)?.[1] ||
    html.match(/fid[=:]\s*['"]?(\d+)/i)?.[1] ||
    '';

  return { formhash, fid };
}

function escapeReplyQuoteText(text: string): string {
  return text.replace(/\[/g, '［').replace(/\]/g, '］').trim();
}

function buildReplyMessage(options: SubmitThreadReplyOptions): string {
  const message = options.message.trim();
  if (!options.quote) return message;

  const fullQuoteText = escapeReplyQuoteText(options.quote.text);
  const quoteText = fullQuoteText.length > REPLY_QUOTE_TEXT_LIMIT
    ? `${fullQuoteText.slice(0, REPLY_QUOTE_TEXT_LIMIT).trimEnd()}...`
    : fullQuoteText;
  const author = escapeReplyQuoteText(options.quote.author);
  const postTime = escapeReplyQuoteText(options.quote.postTime);
  const quoteHeader = `[size=2][url=forum.php?mod=redirect&goto=findpost&pid=${options.quote.postId}&ptid=${options.threadId}][color=#999999]${author} 发表于 ${postTime}[/color][/url][/size]`;
  return `[quote]${quoteHeader}\n${quoteText}[/quote]\n\n${message}`;
}

function parseReplySubmitResult(text: string): SubmitThreadReplyResult {
  const unwrapped = unwrapInajaxPayload(text);
  const plainText = stripHtmlText(unwrapped);

  const lower = unwrapped.toLowerCase();
  const successSignals = [
    'succeedhandle_fastpost',
    'succeedhandle',
    'post_newreply_succeed',
    '发布成功',
    '回复发布成功',
  ];
  if (successSignals.some((signal) => lower.includes(signal.toLowerCase()))) {
    return { success: true, message: plainText || '回复已发送' };
  }

  const errorMatch =
    unwrapped.match(/showDialog\(['"]([^'"]+)/i) ||
    unwrapped.match(/<root><!\[CDATA\[([\s\S]*?)\]\]><\/root>/i);
  const message = stripHtmlText(errorMatch?.[1] || unwrapped);
  const errorSignals = ['errorhandle_', '未登录', '请先登录', '抱歉', '失败', '两次发表间隔'];
  if (errorSignals.some((signal) => unwrapped.includes(signal))) {
    return { success: false, message: message || '回复失败，请稍后重试' };
  }

  if (plainText && plainText.length < 160) {
    return { success: false, message: plainText };
  }

  return { success: true, message: '回复已发送' };
}

export async function submitThreadReply(options: SubmitThreadReplyOptions): Promise<SubmitThreadReplyResult> {
  const message = options.message.trim();
  if (!message) {
    return { success: false, message: '请输入回复内容' };
  }

  const threadUrl = `${FORUM_BASE_URL}/forum.php?mod=viewthread&tid=${encodeURIComponent(options.threadId)}`;
  const threadHtml = await fetchHtml(threadUrl);
  const { formhash, fid } = parseReplyMeta(threadHtml);

  if (!formhash || !fid) {
    return { success: false, message: '没有找到回帖参数，请确认已经登录后再试' };
  }

  const submitUrl = `${FORUM_BASE_URL}/forum.php?mod=post&action=reply&fid=${encodeURIComponent(fid)}&tid=${encodeURIComponent(options.threadId)}&replysubmit=yes&infloat=yes&handlekey=fastpost&inajax=1`;
  const params = new URLSearchParams();
  params.append('formhash', formhash);
  params.append('message', buildReplyMessage(options));
  params.append('subject', '');
  params.append('usesig', '1');
  params.append('posttime', String(Math.floor(Date.now() / 1000)));
  params.append('replysubmit', 'true');
  params.append('handlekey', 'fastpost');

  const requestCookies = getRequestCookies();
  const cookieHeader = requestCookies
    ? Object.entries(requestCookies)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ')
    : '';

  if (IS_NATIVE_APP) {
    const response = await nativeRequest('POST', submitUrl, params.toString(), {
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: threadUrl,
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    });
    return parseReplySubmitResult(unwrapResponseText(response.data));
  }

  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    'Content-Type': 'application/x-www-form-urlencoded',
    Referer: threadUrl,
  };
  if (cookieHeader) {
    headers['X-S1Reader-Cookie'] = cookieHeader;
  }

  const response = await axios.post(getProxiedUrl(submitUrl), params.toString(), {
    headers,
    withCredentials: true,
  });
  return parseReplySubmitResult(unwrapResponseText(response.data));
}

export async function loadForumIndex(): Promise<ForumCategory[]> {
  const html = await fetchHtml('');
  return parseForumIndex(html);
}

export async function loadThreadList(url: string): Promise<{ threads: Thread[]; totalPages: number }> {
  const html = await fetchHtml(url);
  const threads = parseThreadList(html);
  
  let totalPages = 1;
  const $ = cheerio.load(html);
  const $pg = $('.pg');
  if ($pg.length) {
    $pg.find('a').each((_, link) => {
      const href = $(link).attr('href');
      if (!href) return;
      const pageMatch = href.match(/page=(\d+)/);
      if (pageMatch) {
        const pageNum = parseInt(pageMatch[1], 10);
        if (pageNum > totalPages) totalPages = pageNum;
      }
      const threadPageMatch = href.match(/thread-\d+-([^-]+)/);
      if (threadPageMatch) {
        const pageNum = parseInt(threadPageMatch[1], 10);
        if (pageNum > totalPages) totalPages = pageNum;
      }
    });
    const lastLabel = $pg.find('label span').text().trim();
    if (lastLabel) {
      const numMatch = lastLabel.match(/(\d+)/);
      if (numMatch) totalPages = Math.max(totalPages, parseInt(numMatch[1], 10));
    }
  }
  
  return { threads, totalPages };
}

export async function searchThreads(keyword: string, page: number = 1): Promise<{ threads: Thread[]; totalPages: number }> {
  const searchUrl = `search.php?mod=forum&searchsubmit=yes&srchtxt=${encodeURIComponent(keyword)}&page=${page}`;
  const html = await fetchHtml(searchUrl);
  const threads = parseThreadList(html);

  let totalPages = 1;
  const $ = cheerio.load(html);
  const $pg = $('.pg');
  if ($pg.length) {
    $pg.find('a').each((_, link) => {
      const href = $(link).attr('href');
      if (!href) return;
      const pageMatch = href.match(/page=(\d+)/);
      if (pageMatch) {
        const pageNum = parseInt(pageMatch[1], 10);
        if (pageNum > totalPages) totalPages = pageNum;
      }
    });
    const lastLabel = $pg.find('label span').text().trim();
    if (lastLabel) {
      const numMatch = lastLabel.match(/(\d+)/);
      if (numMatch) totalPages = Math.max(totalPages, parseInt(numMatch[1], 10));
    }
  }

  return { threads, totalPages };
}

export async function loadThread(url: string, page: number = 1): Promise<ThreadData> {
  let pageUrl: string;
  if (url.includes('page=')) {
    pageUrl = url;
  } else if (url.match(/thread-\d+-\d+-\d+\.html/)) {
    if (page > 1) {
      pageUrl = url.replace(/thread-(\d+)-\d+-(\d+)\.html/, `thread-$1-${page}-$2.html`);
    } else {
      pageUrl = url;
    }
  } else if (url.match(/thread-\d+-\d+\.html/)) {
    if (page > 1) {
      pageUrl = url.replace(/thread-(\d+)-(\d+)\.html/, `thread-$1-${page}.html`);
    } else {
      pageUrl = url;
    }
  } else if (url.includes('.html')) {
    if (page > 1) {
      pageUrl = url.replace(/-\d+\.html$/, `-${page}.html`);
    } else {
      pageUrl = url;
    }
  } else {
    pageUrl = url.includes('?') ? `${url}&page=${page}` : `${url}?page=${page}`;
  }
  const html = await fetchHtml(pageUrl);
  return parseThread(html, page);
}

export function getProxiedImageUrl(url: string): string {
  if (!url) return url;
  const fullUrl = getFullImageUrl(url);
  if (IS_NATIVE_APP) {
    return fullUrl;
  }
  if (fullUrl.includes('img.stage1st.com') || fullUrl.includes('avatar.stage1st.com')) {
    return `${IMAGE_PROXY_URL}?url=${encodeURIComponent(fullUrl)}`;
  }
  return getProxiedUrl(fullUrl);
}

export function getFullImageUrl(url: string): string {
  if (!url) return url;
  if (url.startsWith('http')) {
    return url;
  }
  if (url.startsWith('//')) {
    return `https:${url}`;
  }
  if (url.startsWith('/')) {
    return `${FORUM_ORIGIN}${url}`;
  }
  return `${FORUM_BASE_URL}/${url}`;
}

export function rewriteImageUrl(url: string): string {
  if (!url) return url;
  if (IS_NATIVE_APP) {
    return getFullImageUrl(url);
  }
  if (url.startsWith('http')) {
    return getProxiedUrl(url);
  }
  if (url.startsWith('//')) {
    return getProxiedUrl(`https:${url}`);
  }
  if (url.startsWith('/')) {
    return getProxiedUrl(`${FORUM_BASE_URL}${url}`);
  }
  return getProxiedUrl(`${FORUM_BASE_URL}/${url}`);
}

export async function fetchNativeImageDataUrl(url: string): Promise<string> {
  const fullUrl = getFullImageUrl(url);
  if (!IS_NATIVE_APP) {
    return getProxiedImageUrl(fullUrl);
  }

  await ensureNativeBaseCookies();
  await syncNativeCookiesToImageHosts();

  const response = await CapacitorHttp.request({
    method: 'GET',
    url: fullUrl,
    headers: {
      ...DEFAULT_REQUEST_HEADERS,
      Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    },
    responseType: 'blob',
    connectTimeout: 15000,
    readTimeout: 15000,
  });

  const contentType = response.headers['content-type'] || response.headers['Content-Type'] || 'image/png';
  const base64Data = typeof response.data === 'string' ? response.data : String(response.data);
  return `data:${contentType};base64,${base64Data}`;
}
