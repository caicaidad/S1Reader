import { useState } from 'react';
import { X, RefreshCw } from 'lucide-react';
import { login, fetchSeccodeImage } from '../services/api';
import type { LoginResult } from '../services/api';
import { useApp } from '../contexts/AppContext';
import { clearThreadListCache } from '../hooks/useForumScraper';

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
}

export function LoginModal({ open, onClose }: LoginModalProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [seccode, setSeccode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loginMeta, setLoginMeta] = useState<{ formhash: string; loginhash: string; seccodeHash: string } | null>(null);
  const [seccodeImageSrc, setSeccodeImageSrc] = useState<string>('');
  const { dispatch } = useApp();

  if (!open) return null;

  const handleLoginResult = (result: LoginResult) => {
    if (result.needSeccode && result.seccodeImageSrc) {
      setLoginMeta({
        formhash: result.formhash || '',
        loginhash: result.loginhash || '',
        seccodeHash: result.seccodeHash || '',
      });
      setSeccodeImageSrc(result.seccodeImageSrc);
      setError(result.message || '请输入验证码');
      return false;
    }

    if (result.success) {
      clearThreadListCache();
      dispatch({
        type: 'SET_AUTH',
        payload: {
          username,
          cookies: result.cookies || {},
        },
      });
      handleClose();
      return true;
    }

    setError(result.message || '登录失败');
    return false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const result = await login(username, password, seccode || undefined, loginMeta || undefined);
      handleLoginResult(result);
    } catch {
      setError('登录请求异常');
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshSeccode = async () => {
    if (!loginMeta?.seccodeHash) return;
    try {
      const src = await fetchSeccodeImage(loginMeta.seccodeHash);
      setSeccodeImageSrc(src);
      setSeccode('');
    } catch {
      setError('刷新验证码失败');
    }
  };

  const handleClose = () => {
    setUsername('');
    setPassword('');
    setSeccode('');
    setError('');
    setLoginMeta(null);
    setSeccodeImageSrc('');
    onClose();
  };

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      handleClose();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={handleOverlayClick}
    >
      <div className="login-dialog bg-ide-bg border border-ide-border rounded-lg p-6 relative">
        <button
          onClick={handleClose}
          className="absolute top-4 right-4 p-1 hover:bg-ide-border rounded"
        >
          <X size={18} />
        </button>

        <h2 className="text-xl font-bold mb-4 text-ide-text-primary">登录 Stage1st</h2>

        <form onSubmit={handleSubmit}>
          {error && (
            <div className="mb-4 p-3 bg-red-500/10 border border-red-500/50 rounded text-red-500 text-sm">
              {error}
            </div>
          )}

          <div className="mb-4">
            <label className="block text-sm font-medium mb-1 text-ide-text-primary">
              用户名
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="login-dialog-input w-full px-3 py-2 border border-ide-border rounded text-ide-text-primary focus:outline-none focus:border-ide-accent"
              required
            />
          </div>

          <div className="mb-4">
            <label className="block text-sm font-medium mb-1 text-ide-text-primary">
              密码
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="login-dialog-input w-full px-3 py-2 border border-ide-border rounded text-ide-text-primary focus:outline-none focus:border-ide-accent"
              required
            />
          </div>

          {seccodeImageSrc && (
            <div className="mb-4">
              <label className="block text-sm font-medium mb-1 text-ide-text-primary">
                验证码
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={seccode}
                  onChange={(e) => setSeccode(e.target.value)}
                  className="login-dialog-input flex-1 px-3 py-2 border border-ide-border rounded text-ide-text-primary focus:outline-none focus:border-ide-accent"
                  required
                />
                <img
                  src={seccodeImageSrc}
                  alt="验证码"
                  className="h-10 border border-ide-border rounded cursor-pointer"
                  onClick={handleRefreshSeccode}
                  title="点击刷新验证码"
                />
                <button
                  type="button"
                  onClick={handleRefreshSeccode}
                  className="p-2 hover:bg-ide-border rounded"
                  title="刷新验证码"
                >
                  <RefreshCw size={16} />
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full btn-primary disabled:opacity-50"
          >
            {loading ? '登录中...' : '登录'}
          </button>
        </form>
      </div>
    </div>
  );
}
