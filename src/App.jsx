import React, { useState, useEffect, useRef, useMemo } from "react";
import { initializeApp, getApps } from "firebase/app";
import {
  getDatabase,
  ref,
  set,
  push,
  onValue,
  onDisconnect,
  remove,
} from "firebase/database";
import {
  MessageCircle,
  Send,
  LogOut,
  Shield,
  Lock,
  Ban,
  Sun,
  Moon,
  Share2,
  Check,
  Clock,
  Trash2,
  X,
  Bell,
  Users,
  Sparkles,
} from "lucide-react";

const FIREBASE_CONFIG =
  typeof window !== "undefined" && window.__FIREBASE_CONFIG__
    ? window.__FIREBASE_CONFIG__
    : null;

const STORAGE_PREFIX = "kanka_app_";
const DB_ROOT = "kanka";
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function buildDmThreadKey(uidA, uidB) {
  return [String(uidA || ""), String(uidB || "")].sort().join("__");
}

function isReservedFdName(rawName) {
  return String(rawName || "").trim().toLocaleUpperCase("tr") === "FD";
}

function hashSecret(secret) {
  const input = `kanka_fd_salt::${String(secret || "")}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function formatRelativeTime(ts) {
  if (!ts) return "Az önce";
  const diffMs = Math.max(0, Date.now() - Number(ts));
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Az önce";
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa önce`;
  return "24 sa içinde";
}

function formatClock(ts) {
  if (!ts) return "";
  try {
    return new Date(Number(ts)).toLocaleTimeString("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function App() {
  const [nickname, setNickname] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(`${STORAGE_PREFIX}nickname`) || "";
  });

  const [statusText, setStatusText] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(`${STORAGE_PREFIX}status_text`) || "";
  });

  const [darkTheme, setDarkTheme] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(`${STORAGE_PREFIX}dark_theme`) === "1";
  });

  const [autoClearOnClose, setAutoClearOnClose] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(`${STORAGE_PREFIX}auto_clear_dm`) === "1";
  });

  const [fdPasswordInput, setFdPasswordInput] = useState("");
  const [fdPasswordConfirm, setFdPasswordConfirm] = useState("");
  const [storedFdAuth, setStoredFdAuth] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}fd_auth`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [isFdAuthenticated, setIsFdAuthenticated] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(`${STORAGE_PREFIX}fd_authed`) === "1";
  });

  const [entered, setEntered] = useState(() => {
    if (typeof window === "undefined") return false;
    const savedNick =
      window.localStorage.getItem(`${STORAGE_PREFIX}nickname`) || "";
    const wasIn =
      window.localStorage.getItem(`${STORAGE_PREFIX}entered`) === "1";
    if (!wasIn || !savedNick.trim()) return false;
    if (
      isReservedFdName(savedNick) &&
      window.localStorage.getItem(`${STORAGE_PREFIX}fd_authed`) !== "1"
    ) {
      return false;
    }
    return true;
  });

  const [myId] = useState(() => {
    if (typeof window === "undefined") return "knk_guest";
    const existing = window.localStorage.getItem(`${STORAGE_PREFIX}uid`);
    if (existing) return existing;
    const created = "knk_" + Math.random().toString(36).slice(2, 9);
    window.localStorage.setItem(`${STORAGE_PREFIX}uid`, created);
    return created;
  });

  const [loginError, setLoginError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [onlineUsers, setOnlineUsers] = useState([]);
  const [recentLoginsMap, setRecentLoginsMap] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}login_history`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [bannedUsers, setBannedUsers] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}banned_users`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [allDmMeta, setAllDmMeta] = useState({});
  const [unreadByPeer, setUnreadByPeer] = useState({});
  const [messageAlert, setMessageAlert] = useState(null);

  const [dmPeer, setDmPeer] = useState(null);
  const [dmMessages, setDmMessages] = useState([]);
  const [dmInput, setDmInput] = useState("");
  const [showAdminPanel, setShowAdminPanel] = useState(true);

  const dbRef = useRef(null);
  const dmBottomRef = useRef(null);
  const seenMsgKeysRef = useRef(new Set());
  const initialThreadsLoadedRef = useRef(new Set());

  const typingFdName = isReservedFdName(nickname);
  const isFdAdmin = entered && isReservedFdName(nickname) && isFdAuthenticated;
  const isMyBanned = Boolean(bannedUsers && bannedUsers[myId]);

  const ui = useMemo(() => {
    if (darkTheme) {
      return {
        page: "bg-[#0f1412] text-[#eef2ef]",
        card: "bg-[#161c19] border-[#25302a] text-[#eef2ef]",
        soft: "bg-[#1d2521] border-[#2c3831] text-[#d3dcd6]",
        input:
          "bg-[#101613] border-[#2d3932] text-[#f3f6f4] placeholder-[#78887f]",
        muted: "text-[#8e9e95]",
        title: "text-[#f5f8f6]",
        divider: "border-[#25302a]",
        accentBtn: "bg-[#2f6f52] hover:bg-[#275c44] text-white",
      };
    }
    return {
      page: "bg-[#f4f6f3] text-[#1b2420]",
      card: "bg-white border-[#dde3dc] text-[#1b2420]",
      soft: "bg-[#f6f8f5] border-[#e2e7e1] text-[#35443b]",
      input:
        "bg-[#f7f9f6] border-[#d7dfd6] text-[#18201c] placeholder-[#829088]",
      muted: "text-[#68776e]",
      title: "text-[#161f1a]",
      divider: "border-[#e6ebe5]",
      accentBtn: "bg-[#245e45] hover:bg-[#1d4d38] text-white",
    };
  }, [darkTheme]);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${STORAGE_PREFIX}nickname`, nickname);
    window.localStorage.setItem(`${STORAGE_PREFIX}status_text`, statusText);
    window.localStorage.setItem(`${STORAGE_PREFIX}dark_theme`, darkTheme ? "1" : "0");
    window.localStorage.setItem(
      `${STORAGE_PREFIX}auto_clear_dm`,
      autoClearOnClose ? "1" : "0"
    );
    window.localStorage.setItem(`${STORAGE_PREFIX}entered`, entered ? "1" : "0");
    window.localStorage.setItem(
      `${STORAGE_PREFIX}fd_authed`,
      isFdAuthenticated ? "1" : "0"
    );
  }, [nickname, statusText, darkTheme, autoClearOnClose, entered, isFdAuthenticated]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      `${STORAGE_PREFIX}login_history`,
      JSON.stringify(recentLoginsMap)
    );
  }, [recentLoginsMap]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      `${STORAGE_PREFIX}banned_users`,
      JSON.stringify(bannedUsers)
    );
  }, [bannedUsers]);

  useEffect(() => {
    if (!FIREBASE_CONFIG || !FIREBASE_CONFIG.databaseURL) return;
    try {
      const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
      dbRef.current = getDatabase(app);
    } catch (err) {
      console.error("kanka Firebase başlatılamadı:", err);
    }
  }, []);

  useEffect(() => {
    if (!dbRef.current) return;

    const unsubFdAuth = onValue(
      ref(dbRef.current, `${DB_ROOT}/admin_config/fd`),
      (snap) => {
        const val = snap.val();
        if (val && val.passwordHash) {
          setStoredFdAuth(val);
          if (typeof window !== "undefined") {
            window.localStorage.setItem(
              `${STORAGE_PREFIX}fd_auth`,
              JSON.stringify(val)
            );
          }
        }
      }
    );

    const unsubBans = onValue(ref(dbRef.current, `${DB_ROOT}/banned_users`), (snap) => {
      const val = snap.val() || {};
      setBannedUsers(val);
    });

    const unsubLogins = onValue(
      ref(dbRef.current, `${DB_ROOT}/login_history`),
      (snap) => {
        const val = snap.val() || {};
        setRecentLoginsMap((prev) => ({ ...prev, ...val }));
      }
    );

    return () => {
      unsubFdAuth();
      unsubBans();
      unsubLogins();
    };
  }, []);

  useEffect(() => {
    if (!isMyBanned || isFdAdmin) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/users/${myId}`));
    }
    setDmPeer(null);
    setEntered(false);
    setLoginError("Yönetici (FD) tarafından engellendiniz.");
  }, [isMyBanned, isFdAdmin, myId]);

  useEffect(() => {
    if (!entered) return;
    const cleanNick = isReservedFdName(nickname) ? "FD" : nickname.trim();
    if (!cleanNick) return;

    const loginTs = Date.now();
    const entry = {
      id: myId,
      name: cleanNick,
      statusText: statusText.trim().slice(0, 50),
      isAdmin: isFdAdmin,
      lastLoginAt: loginTs,
    };

    setRecentLoginsMap((prev) => ({
      ...prev,
      [myId]: { ...(prev[myId] || {}), ...entry },
    }));

    if (dbRef.current) {
      const userRef = ref(dbRef.current, `${DB_ROOT}/users/${myId}`);
      set(userRef, {
        id: myId,
        name: cleanNick,
        statusText: statusText.trim().slice(0, 50),
        isAdmin: isFdAdmin,
        updatedAt: loginTs,
      });
      onDisconnect(userRef).remove();

      set(ref(dbRef.current, `${DB_ROOT}/login_history/${myId}`), entry);

      const unsubUsers = onValue(ref(dbRef.current, `${DB_ROOT}/users`), (snap) => {
        const val = snap.val() || {};
        setOnlineUsers(Object.values(val).filter((u) => u && u.id));
      });

      return () => {
        unsubUsers();
      };
    }
  }, [entered, nickname, statusText, isFdAdmin, myId]);

  useEffect(() => {
    if (!entered || !isFdAdmin || !dbRef.current) return;
    const unsubDms = onValue(ref(dbRef.current, `${DB_ROOT}/dms`), (snap) => {
      const val = snap.val() || {};
      const summary = {};
      Object.entries(val).forEach(([threadKey, msgsObj]) => {
        if (!msgsObj || typeof msgsObj !== "object") return;
        const list = Object.values(msgsObj).filter(Boolean);
        if (list.length === 0) return;
        const sorted = [...list].sort((a, b) => (a.ts || 0) - (b.ts || 0));
        const last = sorted[sorted.length - 1];
        summary[threadKey] = {
          threadKey,
          count: list.length,
          lastTs: last?.ts || 0,
        };
      });
      setAllDmMeta(summary);
    });
    return () => unsubDms();
  }, [entered, isFdAdmin]);

  const activeUsersMap = useMemo(() => {
    const map = new Map();
    onlineUsers.forEach((u) => {
      if (u && u.id && !bannedUsers[u.id]) {
        map.set(u.id, u);
      }
    });
    if (entered && !isMyBanned) {
      map.set(myId, {
        id: myId,
        name: isFdAdmin ? "FD" : nickname.trim() || "kanka",
        statusText: statusText.trim(),
        isAdmin: isFdAdmin,
      });
    }
    return map;
  }, [onlineUsers, bannedUsers, entered, isMyBanned, myId, isFdAdmin, nickname, statusText]);

  const otherUsers = useMemo(() => {
    return Array.from(activeUsersMap.values())
      .filter((u) => u.id !== myId)
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "tr"));
  }, [activeUsersMap, myId]);

  const last24hLogins = useMemo(() => {
    const cutoff = nowTick - TWENTY_FOUR_HOURS_MS;
    return Object.values(recentLoginsMap || {})
      .filter((e) => e && e.id && Number(e.lastLoginAt || 0) >= cutoff)
      .sort((a, b) => Number(b.lastLoginAt || 0) - Number(a.lastLoginAt || 0));
  }, [recentLoginsMap, nowTick]);

  const userNameById = useMemo(() => {
    const map = {};
    Object.values(recentLoginsMap || {}).forEach((e) => {
      if (e && e.id) map[e.id] = e.name || e.id;
    });
    activeUsersMap.forEach((u) => {
      if (u && u.id) map[u.id] = u.name || u.id;
    });
    return map;
  }, [recentLoginsMap, activeUsersMap]);

  useEffect(() => {
    if (!entered || !dbRef.current || otherUsers.length === 0) return;

    const unsubs = otherUsers.map((peer) => {
      const threadKey = buildDmThreadKey(myId, peer.id);
      const threadRef = ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`);

      return onValue(threadRef, (snap) => {
        const val = snap.val() || {};
        const entries = Object.entries(val)
          .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
          .sort((a, b) => (a.ts || 0) - (b.ts || 0));

        if (!initialThreadsLoadedRef.current.has(threadKey)) {
          initialThreadsLoadedRef.current.add(threadKey);
          entries.forEach((m) => {
            const k = m.fbKey || m.id;
            if (k) seenMsgKeysRef.current.add(k);
          });
          return;
        }

        entries.forEach((m) => {
          const k = m.fbKey || m.id;
          if (!k || seenMsgKeysRef.current.has(k)) return;
          seenMsgKeysRef.current.add(k);

          const isFromPeer = m.senderId && m.senderId !== myId;
          const isOpen = dmPeer && dmPeer.id === peer.id;

          if (isFromPeer && !isOpen) {
            setUnreadByPeer((prev) => ({
              ...prev,
              [peer.id]: (prev[peer.id] || 0) + 1,
            }));
            setMessageAlert({
              peer,
              text: m.text || "Yeni mesaj",
            });
          }
        });
      });
    });

    return () => {
      unsubs.forEach((fn) => fn && fn());
    };
  }, [entered, otherUsers, myId, dmPeer]);

  useEffect(() => {
    if (!entered || !dmPeer || !dmPeer.id) {
      setDmMessages([]);
      return;
    }
    if (!dbRef.current) return;
    const threadKey = buildDmThreadKey(myId, dmPeer.id);
    const threadRef = ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`);
    return onValue(threadRef, (snap) => {
      const val = snap.val() || {};
      const arr = Object.entries(val)
        .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
        .sort((a, b) => (a.ts || 0) - (b.ts || 0));
      setDmMessages(arr.slice(-120));
    });
  }, [entered, dmPeer, myId]);

  useEffect(() => {
    if (dmPeer && dmBottomRef.current) {
      dmBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [dmMessages, dmPeer]);

  function showNotice(msg) {
    setNotice(msg);
  }

  function handleEnter(e) {
    if (e) e.preventDefault();
    const cleanNick = nickname.trim();
    if (!cleanNick) {
      setLoginError("Lütfen bir nick yaz.");
      return;
    }
    if (isMyBanned && !isReservedFdName(cleanNick)) {
      setLoginError("Bu hesap yönetici tarafından engellenmiştir.");
      return;
    }

    if (isReservedFdName(cleanNick)) {
      const pass = fdPasswordInput.trim();
      if (pass.length < 4) {
        setLoginError("FD hesabı için en az 4 karakterli parola gir.");
        return;
      }
      const incomingHash = hashSecret(pass);
      if (!storedFdAuth || !storedFdAuth.passwordHash) {
        if (fdPasswordConfirm.trim() !== pass) {
          setLoginError("Parola tekrarı eşleşmiyor.");
          return;
        }
        const authRecord = {
          passwordHash: incomingHash,
          ownerId: myId,
          createdAt: Date.now(),
        };
        setStoredFdAuth(authRecord);
        if (typeof window !== "undefined") {
          window.localStorage.setItem(
            `${STORAGE_PREFIX}fd_auth`,
            JSON.stringify(authRecord)
          );
        }
        if (dbRef.current) {
          set(ref(dbRef.current, `${DB_ROOT}/admin_config/fd`), authRecord);
        }
        setNickname("FD");
        setIsFdAuthenticated(true);
        setLoginError("");
        setEntered(true);
        showNotice("FD yönetici girişi aktif.");
        return;
      }
      if (incomingHash !== storedFdAuth.passwordHash) {
        setLoginError("FD parolası hatalı.");
        return;
      }
      setNickname("FD");
      setIsFdAuthenticated(true);
      setLoginError("");
      setEntered(true);
      showNotice("FD yönetici girişi aktif.");
      return;
    }

    setIsFdAuthenticated(false);
    setNickname(cleanNick);
    setLoginError("");
    setEntered(true);
    showNotice(`${cleanNick} olarak giriş yapıldı.`);
  }

  function handleLogout() {
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/users/${myId}`));
    }
    setDmPeer(null);
    setMessageAlert(null);
    setEntered(false);
  }

  function handleCopyInvite() {
    const shareUrl =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "";
    const text = shareUrl
      ? `kanka'ya gel, sohbet edelim: ${shareUrl}`
      : "kanka'ya gel, sohbet edelim.";
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedInvite(true);
    showNotice("Davet bağlantısı kopyalandı.");
    setTimeout(() => setCopiedInvite(false), 2000);
  }

  function openDm(peer) {
    if (!peer) return;
    setUnreadByPeer((prev) => {
      const next = { ...prev };
      delete next[peer.id];
      return next;
    });
    if (messageAlert && messageAlert.peer && messageAlert.peer.id === peer.id) {
      setMessageAlert(null);
    }
    setDmPeer(peer);
  }

  function deleteThreadByKey(threadKey, label = "Sohbet") {
    if (!threadKey) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`));
    }
    if (dmPeer && buildDmThreadKey(myId, dmPeer.id) === threadKey) {
      setDmMessages([]);
    }
    showNotice(`${label} mesajları silindi.`);
  }

  function handleClearAllThreads() {
    if (!isFdAdmin) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/dms`));
    }
    setAllDmMeta({});
    setDmMessages([]);
    showNotice("Tüm DM sohbetleri temizlendi.");
  }

  function handleCloseDm() {
    if (dmPeer && autoClearOnClose) {
      const threadKey = buildDmThreadKey(myId, dmPeer.id);
      if (dbRef.current) {
        remove(ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`));
      }
      setDmMessages([]);
      showNotice(`${dmPeer.name} ile sohbet kapatılırken temizlendi.`);
    }
    setDmPeer(null);
  }

  function handleSendDm(e) {
    e.preventDefault();
    if (!dmPeer || !dmPeer.id || !dmInput.trim()) return;
    const clean = dmInput.trim();
    setDmInput("");
    const msg = {
      id: "m_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
      senderId: myId,
      senderName: isFdAdmin ? "FD" : nickname.trim(),
      recipientId: dmPeer.id,
      text: clean,
      ts: Date.now(),
    };
    if (dbRef.current) {
      push(
        ref(dbRef.current, `${DB_ROOT}/dms/${buildDmThreadKey(myId, dmPeer.id)}`),
        msg
      );
    } else {
      setDmMessages((prev) => [...prev.slice(-119), msg]);
    }
  }

  function handleBanUser(target) {
    if (!isFdAdmin || !target || !target.id || target.id === myId) return;
    const rec = {
      id: target.id,
      name: target.name || "Kullanıcı",
      bannedAt: Date.now(),
    };
    setBannedUsers((prev) => ({ ...prev, [target.id]: rec }));
    if (dbRef.current) {
      set(ref(dbRef.current, `${DB_ROOT}/banned_users/${target.id}`), rec);
      remove(ref(dbRef.current, `${DB_ROOT}/users/${target.id}`));
    }
    showNotice(`${rec.name} banlandı.`);
  }

  function handleUnbanUser(uid) {
    if (!isFdAdmin || !uid) return;
    setBannedUsers((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/banned_users/${uid}`));
    }
    showNotice("Ban kaldırıldı.");
  }

  function formatThreadLabel(threadKey) {
    const parts = String(threadKey || "").split("__");
    if (parts.length !== 2) return threadKey;
    const a = userNameById[parts[0]] || parts[0];
    const b = userNameById[parts[1]] || parts[1];
    return `${a} ↔ ${b}`;
  }

  const totalOnline = activeUsersMap.size;
  const dmMetaList = useMemo(
    () =>
      Object.values(allDmMeta || {}).sort(
        (a, b) => Number(b.lastTs || 0) - Number(a.lastTs || 0)
      ),
    [allDmMeta]
  );

  if (!entered) {
    const needsFdSetup = typingFdName && (!storedFdAuth || !storedFdAuth.passwordHash);

    return (
      <div className={`min-h-screen ${ui.page} flex flex-col justify-between p-5`}>
        <header className="max-w-md w-full mx-auto flex items-center justify-between pt-1">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-6 h-6 text-[#245e45]" />
            <span className={`text-xl font-black tracking-tight ${ui.title}`}>
              kanka
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${ui.card}`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              {totalOnline} çevrimiçi
            </span>
            <button
              type="button"
              onClick={() => setDarkTheme((d) => !d)}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Tema"
            >
              {darkTheme ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </header>

        <main className="max-w-md w-full mx-auto my-auto py-6 space-y-5">
          <div className="text-center space-y-2">
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold text-[#245e45] ${ui.card}`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Yakın Çevre • Sade Özel Mesajlaşma
            </div>
            <h1 className={`text-3xl font-black tracking-tight ${ui.title}`}>
              Gel, iki kelam edelim.
            </h1>
            <p className={`text-xs ${ui.muted} max-w-xs mx-auto leading-relaxed`}>
              Sadece nick yazıp gir. Konuşmalar iki kişi arasında kalır, istersen
              kapatınca otomatik temizlenir.
            </p>
          </div>

          <form
            onSubmit={handleEnter}
            className={`border rounded-3xl p-5 space-y-4 shadow-sm ${ui.card}`}
          >
            <div className="space-y-1.5">
              <label className={`block text-xs font-extrabold ${ui.title}`}>
                Nick
              </label>
              <input
                type="text"
                maxLength={20}
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  if (loginError) setLoginError("");
                }}
                placeholder="Örn: Ahmet, Zeynep..."
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-[#245e45] ${ui.input}`}
              />
            </div>

            {typingFdName && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                  <Lock className="w-4 h-4" />
                  {needsFdSetup ? "FD Yönetici Parolası Oluştur" : "FD Parolası"}
                </div>
                <input
                  type="password"
                  value={fdPasswordInput}
                  onChange={(e) => {
                    setFdPasswordInput(e.target.value);
                    if (loginError) setLoginError("");
                  }}
                  placeholder={needsFdSetup ? "Yeni parola..." : "Parolan..."}
                  className="w-full px-3.5 py-2 rounded-xl bg-white border border-amber-300 text-sm text-[#18201c]"
                />
                {needsFdSetup && (
                  <input
                    type="password"
                    value={fdPasswordConfirm}
                    onChange={(e) => {
                      setFdPasswordConfirm(e.target.value);
                      if (loginError) setLoginError("");
                    }}
                    placeholder="Parola tekrarı..."
                    className="w-full px-3.5 py-2 rounded-xl bg-white border border-amber-300 text-sm text-[#18201c]"
                  />
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className={`block text-xs font-extrabold ${ui.title}`}>
                Kısa Durum (isteğe bağlı)
              </label>
              <input
                type="text"
                maxLength={50}
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="Örn: Çay molası, buradayım"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-[#245e45] ${ui.input}`}
              />
            </div>

            {loginError && (
              <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2 text-center">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              className={`w-full py-3.5 rounded-2xl font-bold text-sm shadow-sm transition ${ui.accentBtn}`}
            >
              Giriş Yap
            </button>
          </form>
        </main>

        <footer className={`max-w-md w-full mx-auto text-center text-[11px] ${ui.muted}`}>
          kanka
        </footer>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${ui.page} flex flex-col justify-between pb-6`}>
      <div className="max-w-md w-full mx-auto p-4 space-y-4">
        <header className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2 min-w-0">
            <MessageCircle className="w-6 h-6 text-[#245e45] shrink-0" />
            <span className={`text-lg font-black tracking-tight ${ui.title}`}>
              kanka
            </span>
            {isFdAdmin && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-amber-900">
                <Shield className="w-3 h-3" />
                FD
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold ${ui.card}`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              {totalOnline}
            </span>
            <button
              type="button"
              onClick={handleCopyInvite}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Davet Bağlantısını Kopyala"
            >
              {copiedInvite ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setDarkTheme((d) => !d)}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Tema"
            >
              {darkTheme ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Çıkış"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <div
          className={`flex items-center justify-between gap-2 border rounded-2xl px-3.5 py-2.5 text-xs shadow-sm ${ui.card}`}
        >
          <div className="truncate">
            <span className={`font-extrabold ${ui.title}`}>
              {isFdAdmin ? "FD" : nickname.trim()}
            </span>
            {statusText.trim() && (
              <span className={ui.muted}> • {statusText.trim()}</span>
            )}
          </div>
          <label
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer shrink-0 ${ui.muted}`}
          >
            <input
              type="checkbox"
              checked={autoClearOnClose}
              onChange={(e) => setAutoClearOnClose(e.target.checked)}
              className="accent-[#245e45]"
            />
            Kapatınca sil
          </label>
        </div>

        {messageAlert && (
          <div className="bg-[#245e45] text-white rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs shadow-md">
            <button
              type="button"
              onClick={() => openDm(messageAlert.peer)}
              className="flex items-center gap-2 text-left min-w-0 flex-1"
            >
              <Bell className="w-4 h-4 text-amber-300 shrink-0" />
              <span className="truncate">
                <strong>{messageAlert.peer.name}</strong>: &ldquo;{messageAlert.text}&rdquo;
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMessageAlert(null)}
              className="text-white/80 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {notice && (
          <div
            className={`border rounded-2xl px-3.5 py-2 flex items-center justify-between text-xs shadow-sm ${ui.card}`}
          >
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")} className={ui.muted}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isFdAdmin && (
          <section
            className={`border border-amber-300 rounded-2xl p-3.5 space-y-3 shadow-sm ${ui.card}`}
          >
            <div className="flex items-center justify-between">
              <div className="text-xs font-extrabold text-amber-700 flex items-center gap-1.5">
                <Shield className="w-4 h-4" />
                FD Yönetim
              </div>
              <button
                type="button"
                onClick={() => setShowAdminPanel((s) => !s)}
                className={`text-[11px] font-bold underline ${ui.muted}`}
              >
                {showAdminPanel ? "Gizle" : "Göster"}
              </button>
            </div>

            {showAdminPanel && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-extrabold">
                    <span className="inline-flex items-center gap-1.5">
                      <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                      Aktif Sohbetler ({dmMetaList.length})
                    </span>
                    {dmMetaList.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllThreads}
                        className="text-[10px] font-bold text-rose-600 underline"
                      >
                        Tümünü Temizle
                      </button>
                    )}
                  </div>
                  {dmMetaList.length === 0 ? (
                    <p className={`text-[11px] ${ui.muted}`}>
                      Veritabanında aktif DM kaydı yok.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {dmMetaList.map((item) => (
                        <div
                          key={item.threadKey}
                          className={`border rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] ${ui.soft}`}
                        >
                          <div className="min-w-0">
                            <div className={`font-bold truncate ${ui.title}`}>
                              {formatThreadLabel(item.threadKey)}
                            </div>
                            <div className={ui.muted}>
                              {item.count} mesaj • {formatRelativeTime(item.lastTs)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              deleteThreadByKey(
                                item.threadKey,
                                formatThreadLabel(item.threadKey)
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold shrink-0"
                          >
                            Sil
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`pt-2.5 border-t space-y-2 ${ui.divider}`}>
                  <div className="text-xs font-extrabold flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#245e45]" />
                    Son 24 Saatte Giriş Yapanlar ({last24hLogins.length})
                  </div>
                  {last24hLogins.length === 0 ? (
                    <p className={`text-[11px] ${ui.muted}`}>Henüz giriş kaydı yok.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {last24hLogins.map((entry) => {
                        const online = activeUsersMap.has(entry.id);
                        const banned = Boolean(bannedUsers && bannedUsers[entry.id]);
                        return (
                          <div
                            key={entry.id}
                            className={`border rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] ${ui.soft}`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    online ? "bg-emerald-500" : "bg-slate-400"
                                  }`}
                                />
                                <span className={`font-extrabold truncate ${ui.title}`}>
                                  {entry.name}
                                </span>
                                {banned && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[10px]">
                                    Banlı
                                  </span>
                                )}
                              </div>
                              <div className={ui.muted}>
                                {formatRelativeTime(entry.lastLoginAt)}
                              </div>
                            </div>
                            {entry.id !== myId && !banned && (
                              <button
                                type="button"
                                onClick={() => handleBanUser(entry)}
                                className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold shrink-0"
                              >
                                Banla
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {Object.keys(bannedUsers).length > 0 && (
                  <div className={`flex flex-wrap gap-1.5 pt-2 border-t ${ui.divider}`}>
                    {Object.values(bannedUsers).map((b) => (
                      <span
                        key={b.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] ${ui.soft}`}
                      >
                        {b.name}
                        <button
                          type="button"
                          onClick={() => handleUnbanUser(b.id)}
                          className="font-bold text-emerald-700 underline"
                        >
                          Kaldır
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        <section className={`border rounded-3xl p-4 space-y-3 shadow-sm ${ui.card}`}>
          <div className="flex items-center justify-between">
            <h2 className={`text-sm font-black flex items-center gap-1.5 ${ui.title}`}>
              <Users className="w-4 h-4 text-[#245e45]" />
              Çevrimiçi Kankalar ({otherUsers.length})
            </h2>
          </div>

          {otherUsers.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <p className={`text-xs ${ui.muted}`}>
                Şu an senden başka çevrimiçi kimse yok.
              </p>
              <button
                type="button"
                onClick={handleCopyInvite}
                className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${ui.accentBtn}`}
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{copiedInvite ? "Kopyalandı" : "Davet Bağlantısını Kopyala"}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {otherUsers.map((peer) => {
                const unread = unreadByPeer[peer.id] || 0;
                return (
                  <div
                    key={peer.id}
                    className={`flex items-center justify-between gap-2 border rounded-2xl px-3.5 py-3 ${ui.soft}`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <span className={`text-xs font-extrabold truncate ${ui.title}`}>
                          {peer.name}
                        </span>
                        {peer.isAdmin && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-bold">
                            FD
                          </span>
                        )}
                      </div>
                      {peer.statusText && (
                        <p className={`text-[11px] truncate mt-0.5 ${ui.muted}`}>
                          {peer.statusText}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isFdAdmin && (
                        <button
                          type="button"
                          onClick={() => handleBanUser(peer)}
                          className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700"
                          title="Banla"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openDm(peer)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${ui.accentBtn}`}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Mesaj</span>
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                            {unread}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <footer className={`max-w-md w-full mx-auto text-center text-[11px] ${ui.muted}`}>
        kanka • İki kişilik özel DM alanı
      </footer>

      {dmPeer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <div
            className={`border rounded-2xl max-w-md w-full p-4 space-y-3 shadow-xl ${ui.card}`}
          >
            <div className={`flex items-center justify-between border-b pb-2 gap-2 ${ui.divider}`}>
              <div className="min-w-0">
                <h3 className={`text-sm font-extrabold truncate ${ui.title}`}>
                  {dmPeer.name}
                </h3>
                <p className={`text-[11px] truncate ${ui.muted}`}>
                  İki kişilik özel sohbet
                  {autoClearOnClose ? " • Kapatınca silinecek" : ""}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    deleteThreadByKey(buildDmThreadKey(myId, dmPeer.id), dmPeer.name)
                  }
                  className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700"
                  title="Sohbeti Şimdi Sil"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleCloseDm}
                  className={`p-1.5 rounded-lg border ${ui.soft}`}
                  title="Kapat"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="h-64 overflow-y-auto space-y-2 pr-1">
              {dmMessages.length === 0 ? (
                <p className={`text-xs text-center py-10 ${ui.muted}`}>
                  Henüz mesaj yok. İlk mesajı yazabilirsin.
                </p>
              ) : (
                dmMessages.map((m) => {
                  const mine = m.senderId === myId;
                  return (
                    <div
                      key={m.fbKey || m.id}
                      className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`px-3 py-2 rounded-2xl text-xs max-w-[82%] ${
                          mine
                            ? "bg-[#245e45] text-white rounded-br-sm"
                            : `${ui.soft} rounded-bl-sm`
                        }`}
                      >
                        <div>{m.text}</div>
                        <div
                          className={`text-[9px] mt-1 ${
                            mine ? "text-white/70 text-right" : ui.muted
                          }`}
                        >
                          {formatClock(m.ts)}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={dmBottomRef} />
            </div>

            <form onSubmit={handleSendDm} className="flex items-center gap-2">
              <input
                type="text"
                value={dmInput}
                onChange={(e) => setDmInput(e.target.value)}
                placeholder={`${dmPeer.name} kişisine yaz...`}
                className={`flex-1 px-3.5 py-2.5 rounded-xl border text-xs ${ui.input}`}
              />
              <button
                type="submit"
                className={`p-2.5 rounded-xl ${ui.accentBtn}`}
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
