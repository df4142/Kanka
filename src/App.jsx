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
  Send,
  LogOut,
  Shield,
  Lock,
  Ban,
  Sun,
  Moon,
  Share2,
  Check,
  CheckCheck,
  Clock,
  Trash2,
  X,
  Bell,
  Search,
  ArrowLeft,
  Menu,
  Users,
  MessageSquare,
} from "lucide-react";

const FIREBASE_CONFIG =
  typeof window !== "undefined" && window.__FIREBASE_CONFIG__
    ? window.__FIREBASE_CONFIG__
    : null;

const STORAGE_PREFIX = "kanka_tg_";
const DB_ROOT = "kanka";
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const AVATAR_COLORS = [
  "bg-[#e17076]",
  "bg-[#faa774]",
  "bg-[#a695e7]",
  "bg-[#7bc862]",
  "bg-[#6ec9cb]",
  "bg-[#65aadd]",
  "bg-[#ee7aae]",
];

function getAvatarColor(str) {
  const s = String(str || "k");
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += s.charCodeAt(i);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

function getInitials(name) {
  const clean = String(name || "?").trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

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
  if (diffMin < 60) return `${diffMin} dk`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa`;
  return "24s+";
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
    if (typeof window === "undefined") return true;
    const saved = window.localStorage.getItem(`${STORAGE_PREFIX}dark_theme`);
    return saved === null ? true : saved === "1";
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
  const [toast, setToast] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [adminTab, setAdminTab] = useState("chats"); // "chats" | "logins" | "bans"
  const [showAdminModal, setShowAdminModal] = useState(false);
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
  const [lastMsgByPeer, setLastMsgByPeer] = useState({});
  const [messageAlert, setMessageAlert] = useState(null);

  const [dmPeer, setDmPeer] = useState(null);
  const [dmMessages, setDmMessages] = useState([]);
  const [dmInput, setDmInput] = useState("");

  const dbRef = useRef(null);
  const dmBottomRef = useRef(null);
  const seenMsgKeysRef = useRef(new Set());
  const initialThreadsLoadedRef = useRef(new Set());

  const typingFdName = isReservedFdName(nickname);
  const isFdAdmin = entered && isReservedFdName(nickname) && isFdAuthenticated;
  const isMyBanned = Boolean(bannedUsers && bannedUsers[myId]);

  const tg = useMemo(() => {
    if (darkTheme) {
      return {
        bg: "bg-[#0e1621] text-[#f5f5f5]",
        panel: "bg-[#17212b] text-[#f5f5f5]",
        header: "bg-[#17212b] border-[#0e1621] text-white",
        hover: "hover:bg-[#202b36]",
        activeRow: "bg-[#2b5278]",
        border: "border-[#0e1621]",
        divider: "border-[#232e3c]",
        input: "bg-[#242f3d] text-white placeholder-[#708499] border-transparent",
        muted: "text-[#7f91a4]",
        chatBg: "bg-[#0e1621]",
        msgOut: "bg-[#2b5278] text-white",
        msgIn: "bg-[#182533] text-[#f5f5f5]",
        accent: "bg-[#2b5278] hover:bg-[#33618e] text-white",
        accentText: "text-[#6ab2f2]",
      };
    }
    return {
      bg: "bg-[#e7ebf0] text-[#111b21]",
      panel: "bg-white text-[#111b21]",
      header: "bg-[#517da2] border-[#456c8d] text-white",
      hover: "hover:bg-[#f1f3f5]",
      activeRow: "bg-[#e6f0f8]",
      border: "border-[#e4e8ec]",
      divider: "border-[#e6eaee]",
      input: "bg-[#f1f3f5] text-[#111b21] placeholder-[#8292a0] border-transparent",
      muted: "text-[#707579]",
      chatBg: "bg-[#8db5c0]/30",
      msgOut: "bg-[#effdde] text-[#111b21]",
      msgIn: "bg-white text-[#111b21]",
      accent: "bg-[#2481cc] hover:bg-[#1e70b3] text-white",
      accentText: "text-[#2481cc]",
    };
  }, [darkTheme]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(t);
  }, [toast]);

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
      setBannedUsers(snap.val() || {});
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

      return () => unsubUsers();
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
      if (u && u.id && !bannedUsers[u.id]) map.set(u.id, u);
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
    const q = searchQuery.trim().toLocaleLowerCase("tr");
    return Array.from(activeUsersMap.values())
      .filter((u) => u.id !== myId)
      .filter((u) =>
        q ? (u.name || "").toLocaleLowerCase("tr").includes(q) : true
      )
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "tr"));
  }, [activeUsersMap, myId, searchQuery]);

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

        if (entries.length > 0) {
          const last = entries[entries.length - 1];
          setLastMsgByPeer((prev) => ({ ...prev, [peer.id]: last }));
        }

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
            setMessageAlert({ peer, text: m.text || "Yeni mesaj" });
          }
        });
      });
    });

    return () => unsubs.forEach((fn) => fn && fn());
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
      setDmMessages(arr.slice(-150));
    });
  }, [entered, dmPeer, myId]);

  useEffect(() => {
    if (dmPeer && dmBottomRef.current) {
      dmBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [dmMessages, dmPeer]);

  function handleEnter(e) {
    if (e) e.preventDefault();
    const cleanNick = nickname.trim();
    if (!cleanNick) {
      setLoginError("Lütfen bir nick gir.");
      return;
    }
    if (isMyBanned && !isReservedFdName(cleanNick)) {
      setLoginError("Bu hesap yönetici tarafından engellenmiştir.");
      return;
    }

    if (isReservedFdName(cleanNick)) {
      const pass = fdPasswordInput.trim();
      if (pass.length < 4) {
        setLoginError("FD için en az 4 karakterli parola gir.");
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
        setToast("FD yönetici girişi aktif.");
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
      setToast("FD yönetici girişi aktif.");
      return;
    }

    setIsFdAuthenticated(false);
    setNickname(cleanNick);
    setLoginError("");
    setEntered(true);
    setToast(`${cleanNick} olarak giriş yapıldı.`);
  }

  function handleLogout() {
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/users/${myId}`));
    }
    setDmPeer(null);
    setMessageAlert(null);
    setDrawerOpen(false);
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
    setToast("Davet bağlantısı kopyalandı.");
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
    setToast(`${label} mesajları silindi.`);
  }

  function handleClearAllThreads() {
    if (!isFdAdmin) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/dms`));
    }
    setAllDmMeta({});
    setDmMessages([]);
    setToast("Tüm sohbetler temizlendi.");
  }

  function handleCloseDm() {
    if (dmPeer && autoClearOnClose) {
      const threadKey = buildDmThreadKey(myId, dmPeer.id);
      if (dbRef.current) {
        remove(ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`));
      }
      setDmMessages([]);
      setToast(`${dmPeer.name} ile sohbet kapatılırken silindi.`);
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
    setLastMsgByPeer((prev) => ({ ...prev, [dmPeer.id]: msg }));
    if (dbRef.current) {
      push(
        ref(dbRef.current, `${DB_ROOT}/dms/${buildDmThreadKey(myId, dmPeer.id)}`),
        msg
      );
    } else {
      setDmMessages((prev) => [...prev.slice(-149), msg]);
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
    setToast(`${rec.name} banlandı.`);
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
    setToast("Ban kaldırıldı.");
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

  // ---------------- GİRİŞ EKRANI (TELEGRAM TARZI) ----------------
  if (!entered) {
    const needsFdSetup = typingFdName && (!storedFdAuth || !storedFdAuth.passwordHash);

    return (
      <div className={`min-h-screen ${tg.bg} flex flex-col items-center justify-center p-4`}>
        <div className={`w-full max-w-sm ${tg.panel} rounded-3xl shadow-2xl border ${tg.divider} p-7 space-y-6`}>
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#2aabee] to-[#229ed9] flex items-center justify-center shadow-lg">
              <Send className="w-9 h-9 text-white -ml-0.5 mt-0.5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">kanka</h1>
              <p className={`text-sm mt-1 ${tg.muted}`}>
                Hızlı, sade ve iki kişilik özel sohbet
              </p>
            </div>
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${darkTheme ? "bg-[#242f3d] text-[#6ab2f2]" : "bg-[#e8f4fc] text-[#2481cc]"}`}>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {totalOnline} kişi çevrimiçi
            </span>
          </div>

          <form onSubmit={handleEnter} className="space-y-4">
            <div className="space-y-1.5">
              <label className={`block text-xs font-semibold uppercase tracking-wider ${tg.muted}`}>
                Kullanıcı Adı (Nick)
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
                className={`w-full px-4 py-3 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#2481cc] transition ${tg.input}`}
              />
            </div>

            {typingFdName && (
              <div className={`p-3.5 rounded-xl border space-y-2.5 ${darkTheme ? "bg-[#202b36] border-[#334658]" : "bg-amber-50 border-amber-200"}`}>
                <div className={`flex items-center gap-1.5 text-xs font-bold ${darkTheme ? "text-amber-300" : "text-amber-800"}`}>
                  <Lock className="w-4 h-4" />
                  {needsFdSetup ? "FD Yönetici Parolası Oluştur" : "FD Yönetici Parolası"}
                </div>
                <input
                  type="password"
                  value={fdPasswordInput}
                  onChange={(e) => {
                    setFdPasswordInput(e.target.value);
                    if (loginError) setLoginError("");
                  }}
                  placeholder={needsFdSetup ? "Yeni parola (min 4 karakter)" : "Parolan..."}
                  className={`w-full px-3.5 py-2.5 rounded-lg text-sm outline-none ${tg.input}`}
                />
                {needsFdSetup && (
                  <input
                    type="password"
                    value={fdPasswordConfirm}
                    onChange={(e) => {
                      setFdPasswordConfirm(e.target.value);
                      if (loginError) setLoginError("");
                    }}
                    placeholder="Parolayı tekrar gir"
                    className={`w-full px-3.5 py-2.5 rounded-lg text-sm outline-none ${tg.input}`}
                  />
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className={`block text-xs font-semibold uppercase tracking-wider ${tg.muted}`}>
                Hakkında / Durum (İsteğe Bağlı)
              </label>
              <input
                type="text"
                maxLength={50}
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="Örn: Müsaitim, yazabilirsin"
                className={`w-full px-4 py-3 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#2481cc] transition ${tg.input}`}
              />
            </div>

            {loginError && (
              <div className="text-xs font-medium text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2.5 text-center">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              className={`w-full py-3.5 rounded-xl font-semibold text-sm uppercase tracking-wide shadow-md transition ${tg.accent}`}
            >
              Sohbete Başla
            </button>
          </form>

          <div className="flex items-center justify-between pt-2 border-t border-white/10">
            <span className={`text-xs ${tg.muted}`}>Görünüm</span>
            <button
              type="button"
              onClick={() => setDarkTheme((d) => !d)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium ${darkTheme ? "bg-[#242f3d] text-white" : "bg-[#f1f3f5] text-[#111b21]"}`}
            >
              {darkTheme ? <Sun className="w-3.5 h-3.5 text-amber-300" /> : <Moon className="w-3.5 h-3.5 text-[#517da2]" />}
              {darkTheme ? "Açık Tema" : "Koyu Tema"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- ANA TELEGRAM ARAYÜZÜ ----------------
  return (
    <div className={`h-screen w-screen overflow-hidden flex flex-col ${tg.bg}`}>
      {/* Toast Bildirimi */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[70] bg-black/80 text-white text-xs font-medium px-4 py-2 rounded-full shadow-lg">
          {toast}
        </div>
      )}

      {/* Gelen Mesaj Banner */}
      {messageAlert && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[60] w-[92%] max-w-md bg-[#2481cc] text-white rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => openDm(messageAlert.peer)}
            className="flex items-center gap-3 min-w-0 flex-1 text-left"
          >
            <Bell className="w-4 h-4 shrink-0 text-amber-200" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{messageAlert.peer.name}</div>
              <div className="text-[11px] text-white/90 truncate">{messageAlert.text}</div>
            </div>
          </button>
          <button type="button" onClick={() => setMessageAlert(null)} className="text-white/80 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Üst / Ana Gövde */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* SOL PANEL (Sohbet Listesi) */}
        <aside
          className={`${
            dmPeer ? "hidden md:flex" : "flex"
          } flex-col w-full md:w-[340px] lg:w-[380px] shrink-0 ${tg.panel} border-r ${tg.divider}`}
        >
          {/* Üst Telegram Bar */}
          <header className={`h-14 px-3 flex items-center justify-between gap-2 shrink-0 ${tg.header}`}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="p-2 rounded-full hover:bg-white/10 transition"
                title="Menü"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-bold text-lg tracking-tight">kanka</span>
              {isFdAdmin && (
                <span className="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-black">
                  FD
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {isFdAdmin && (
                <button
                  type="button"
                  onClick={() => setShowAdminModal(true)}
                  className="p-2 rounded-full hover:bg-white/10 transition"
                  title="FD Yönetim Paneli"
                >
                  <Shield className="w-5 h-5 text-amber-300" />
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyInvite}
                className="p-2 rounded-full hover:bg-white/10 transition"
                title="Davet Bağlantısını Kopyala"
              >
                {copiedInvite ? <Check className="w-5 h-5 text-emerald-300" /> : <Share2 className="w-5 h-5" />}
              </button>
            </div>
          </header>

          {/* Arama Çubuğu */}
          <div className={`p-2.5 border-b ${tg.divider}`}>
            <div className={`flex items-center gap-2 px-3 py-2 rounded-full ${tg.input}`}>
              <Search className={`w-4 h-4 shrink-0 ${tg.muted}`} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Arkadaş ara..."
                className="w-full bg-transparent text-sm outline-none"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery("")}>
                  <X className={`w-4 h-4 ${tg.muted}`} />
                </button>
              )}
            </div>
          </div>

          {/* Kişi / Sohbet Listesi */}
          <div className="flex-1 overflow-y-auto">
            {otherUsers.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full px-6 text-center space-y-4">
                <div className={`w-16 h-16 rounded-full flex items-center justify-center ${darkTheme ? "bg-[#202b36]" : "bg-[#e8f4fc]"}`}>
                  <Users className={`w-8 h-8 ${tg.accentText}`} />
                </div>
                <div className="space-y-1">
                  <p className="font-semibold text-sm">Şu an kimse çevrimiçi değil</p>
                  <p className={`text-xs ${tg.muted}`}>
                    Bağlantıyı kankalarına gönder, anında yazışmaya başla.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className={`px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 shadow ${tg.accent}`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{copiedInvite ? "Kopyalandı!" : "Davet Linkini Kopyala"}</span>
                </button>
              </div>
            ) : (
              otherUsers.map((peer) => {
                const unread = unreadByPeer[peer.id] || 0;
                const lastMsg = lastMsgByPeer[peer.id];
                const isSelected = dmPeer && dmPeer.id === peer.id;
                return (
                  <button
                    key={peer.id}
                    type="button"
                    onClick={() => openDm(peer)}
                    className={`w-full px-3.5 py-3 flex items-center gap-3 text-left transition border-b ${tg.divider} ${
                      isSelected ? tg.activeRow : tg.hover
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`w-12 h-12 rounded-full ${getAvatarColor(
                          peer.name
                        )} flex items-center justify-center text-white font-bold text-sm shadow-sm`}
                      >
                        {getInitials(peer.name)}
                      </div>
                      <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-[#17212b]" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-sm truncate">{peer.name}</span>
                          {peer.isAdmin && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 text-[9px] font-black">
                              FD
                            </span>
                          )}
                        </div>
                        <span className={`text-[11px] shrink-0 ${isSelected && darkTheme ? "text-white/80" : tg.muted}`}>
                          {lastMsg ? formatClock(lastMsg.ts) : "çevrimiçi"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className={`text-xs truncate ${isSelected && darkTheme ? "text-white/80" : tg.muted}`}>
                          {lastMsg
                            ? `${lastMsg.senderId === myId ? "Sen: " : ""}${lastMsg.text}`
                            : peer.statusText || "Sohbet başlatmak için dokun"}
                        </p>
                        {unread > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#2481cc] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* SAĞ PANEL (Aktif Sohbet Ekranı) */}
        <main
          className={`${
            dmPeer ? "flex" : "hidden md:flex"
          } flex-1 flex-col h-full ${tg.chatBg}`}
        >
          {dmPeer ? (
            <>
              {/* Sohbet Üst Bar */}
              <header className={`h-14 px-3 flex items-center justify-between gap-2 shrink-0 ${tg.header} shadow-sm`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={handleCloseDm}
                    className="p-1.5 rounded-full hover:bg-white/10 transition md:hidden"
                    title="Geri"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div
                    className={`w-9 h-9 rounded-full ${getAvatarColor(
                      dmPeer.name
                    )} flex items-center justify-center text-white font-bold text-xs shrink-0`}
                  >
                    {getInitials(dmPeer.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate leading-tight">
                      {dmPeer.name}
                    </div>
                    <div className="text-[11px] text-white/75 truncate leading-tight">
                      {autoClearOnClose ? "kapatınca sil açık" : "çevrimiçi"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isFdAdmin && dmPeer.id !== myId && (
                    <button
                      type="button"
                      onClick={() => handleBanUser(dmPeer)}
                      className="p-2 rounded-full hover:bg-white/10 transition text-rose-300"
                      title="Kullanıcıyı Banla"
                    >
                      <Ban className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      deleteThreadByKey(buildDmThreadKey(myId, dmPeer.id), dmPeer.name)
                    }
                    className="p-2 rounded-full hover:bg-white/10 transition"
                    title="Sohbeti Temizle"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseDm}
                    className="p-2 rounded-full hover:bg-white/10 transition hidden md:block"
                    title="Sohbeti Kapat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </header>

              {/* Mesaj Alanı */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2">
                {dmMessages.length === 0 ? (
                  <div className="h-full flex items-center justify-center">
                    <div className={`px-4 py-2 rounded-2xl text-xs shadow-sm ${darkTheme ? "bg-[#182533] text-[#7f91a4]" : "bg-white/80 text-[#556]"}`}>
                      Henüz mesaj yok. İlk mesajı yazabilirsin.
                    </div>
                  </div>
                ) : (
                  dmMessages.map((m) => {
                    const mine = m.senderId === myId;
                    return (
                      <div
                        key={m.fbKey || m.id}
                        className={`flex ${mine ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[78%] sm:max-w-[65%] px-3.5 py-2 rounded-2xl shadow-sm text-sm leading-relaxed ${
                            mine
                              ? `${tg.msgOut} rounded-br-sm`
                              : `${tg.msgIn} rounded-bl-sm`
                          }`}
                        >
                          <div className="break-words whitespace-pre-wrap">{m.text}</div>
                          <div
                            className={`flex items-center justify-end gap-1 text-[10px] mt-0.5 ${
                              mine
                                ? darkTheme
                                  ? "text-white/60"
                                  : "text-[#579450]"
                                : tg.muted
                            }`}
                          >
                            <span>{formatClock(m.ts)}</span>
                            {mine && <CheckCheck className="w-3.5 h-3.5" />}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={dmBottomRef} />
              </div>

              {/* Mesaj Yazma Barı */}
              <form
                onSubmit={handleSendDm}
                className={`p-2.5 sm:px-4 flex items-center gap-2 border-t ${tg.divider} ${tg.panel}`}
              >
                <input
                  type="text"
                  value={dmInput}
                  onChange={(e) => setDmInput(e.target.value)}
                  placeholder="Mesaj yaz..."
                  className={`flex-1 px-4 py-2.5 rounded-full text-sm outline-none ${tg.input}`}
                />
                <button
                  type="submit"
                  disabled={!dmInput.trim()}
                  className="w-10 h-10 rounded-full bg-[#2481cc] hover:bg-[#1e70b3] disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition shadow"
                >
                  <Send className="w-4 h-4 -ml-0.5" />
                </button>
              </form>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div className="w-16 h-16 rounded-full bg-black/20 flex items-center justify-center">
                <MessageSquare className="w-8 h-8 text-white/70" />
              </div>
              <div className={`px-4 py-1.5 rounded-full text-xs font-medium ${darkTheme ? "bg-[#182533] text-[#7f91a4]" : "bg-white/70 text-[#456]"}`}>
                Sohbet başlatmak için soldan bir kişi seç
              </div>
            </div>
          )}
        </main>
      </div>

      {/* SOL AÇILIR MENÜ (TELEGRAM DRAWER) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setDrawerOpen(false)}
          />
          <div className={`relative w-72 max-w-[82%] h-full ${tg.panel} shadow-2xl flex flex-col z-10`}>
            <div className={`p-5 ${tg.header} space-y-3`}>
              <div className="flex items-center justify-between">
                <div
                  className={`w-14 h-14 rounded-full ${getAvatarColor(
                    nickname
                  )} flex items-center justify-center text-white font-bold text-lg shadow`}
                >
                  {getInitials(isFdAdmin ? "FD" : nickname)}
                </div>
                <button
                  type="button"
                  onClick={() => setDarkTheme((d) => !d)}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20"
                  title="Tema Değiştir"
                >
                  {darkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              </div>
              <div>
                <div className="font-bold text-base flex items-center gap-1.5">
                  {isFdAdmin ? "FD" : nickname.trim()}
                  {isFdAdmin && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black">
                      YÖNETİCİ
                    </span>
                  )}
                </div>
                <div className="text-xs text-white/75 truncate">
                  {statusText.trim() || `${totalOnline} çevrimiçi`}
                </div>
              </div>
            </div>

            <div className="flex-1 py-2 space-y-1 text-sm">
              <label className={`w-full px-5 py-3 flex items-center justify-between cursor-pointer ${tg.hover}`}>
                <span className="flex items-center gap-3 font-medium">
                  <Trash2 className={`w-4 h-4 ${tg.muted}`} />
                  Kapatınca sohbeti sil
                </span>
                <input
                  type="checkbox"
                  checked={autoClearOnClose}
                  onChange={(e) => setAutoClearOnClose(e.target.checked)}
                  className="w-4 h-4 accent-[#2481cc]"
                />
              </label>

              {isFdAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setShowAdminModal(true);
                  }}
                  className={`w-full px-5 py-3 flex items-center gap-3 font-medium text-left ${tg.hover}`}
                >
                  <Shield className="w-4 h-4 text-amber-400" />
                  <span>FD Yönetim Paneli</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  handleCopyInvite();
                  setDrawerOpen(false);
                }}
                className={`w-full px-5 py-3 flex items-center gap-3 font-medium text-left ${tg.hover}`}
              >
                <Share2 className={`w-4 h-4 ${tg.muted}`} />
                <span>Arkadaş Davet Et</span>
              </button>

              <button
                type="button"
                onClick={() => setDarkTheme((d) => !d)}
                className={`w-full px-5 py-3 flex items-center gap-3 font-medium text-left ${tg.hover}`}
              >
                {darkTheme ? (
                  <Sun className="w-4 h-4 text-amber-300" />
                ) : (
                  <Moon className={`w-4 h-4 ${tg.muted}`} />
                )}
                <span>{darkTheme ? "Açık Temaya Geç" : "Koyu Temaya Geç"}</span>
              </button>

              <div className={`my-2 border-t ${tg.divider}`} />

              <button
                type="button"
                onClick={handleLogout}
                className={`w-full px-5 py-3 flex items-center gap-3 font-medium text-left text-rose-400 ${tg.hover}`}
              >
                <LogOut className="w-4 h-4" />
                <span>Çıkış Yap</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FD YÖNETİM MODAL */}
      {isFdAdmin && showAdminModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md ${tg.panel} rounded-2xl border ${tg.divider} shadow-2xl overflow-hidden flex flex-col max-h-[85vh]`}>
            <div className={`px-4 py-3.5 ${tg.header} flex items-center justify-between`}>
              <div className="flex items-center gap-2 font-bold text-sm">
                <Shield className="w-4 h-4 text-amber-300" />
                <span>FD Yönetim Paneli</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                className="p-1 rounded-full hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`grid grid-cols-3 text-xs font-semibold border-b ${tg.divider}`}>
              <button
                type="button"
                onClick={() => setAdminTab("chats")}
                className={`py-2.5 border-b-2 transition ${
                  adminTab === "chats" ? "border-[#2481cc] text-[#2481cc]" : `border-transparent ${tg.muted}`
                }`}
              >
                Sohbetler ({dmMetaList.length})
              </button>
              <button
                type="button"
                onClick={() => setAdminTab("logins")}
                className={`py-2.5 border-b-2 transition ${
                  adminTab === "logins" ? "border-[#2481cc] text-[#2481cc]" : `border-transparent ${tg.muted}`
                }`}
              >
                Son 24s ({last24hLogins.length})
              </button>
              <button
                type="button"
                onClick={() => setAdminTab("bans")}
                className={`py-2.5 border-b-2 transition ${
                  adminTab === "bans" ? "border-[#2481cc] text-[#2481cc]" : `border-transparent ${tg.muted}`
                }`}
              >
                Banlı ({Object.keys(bannedUsers).length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {adminTab === "chats" && (
                <>
                  {dmMetaList.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllThreads}
                      className="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold mb-2"
                    >
                      Tüm DM Sohbetlerini Temizle
                    </button>
                  )}
                  {dmMetaList.length === 0 ? (
                    <p className={`text-xs text-center py-8 ${tg.muted}`}>
                      Veritabanında aktif DM kaydı yok.
                    </p>
                  ) : (
                    dmMetaList.map((item) => (
                      <div
                        key={item.threadKey}
                        className={`p-3 rounded-xl flex items-center justify-between gap-2 text-xs ${darkTheme ? "bg-[#202b36]" : "bg-[#f1f3f5]"}`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold truncate">{formatThreadLabel(item.threadKey)}</div>
                          <div className={`text-[11px] ${tg.muted}`}>
                            {item.count} mesaj • {formatRelativeTime(item.lastTs)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            deleteThreadByKey(item.threadKey, formatThreadLabel(item.threadKey))
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold shrink-0"
                        >
                          Sil
                        </button>
                      </div>
                    ))
                  )}
                </>
              )}

              {adminTab === "logins" && (
                last24hLogins.length === 0 ? (
                  <p className={`text-xs text-center py-8 ${tg.muted}`}>
                    Son 24 saatte giriş kaydı yok.
                  </p>
                ) : (
                  last24hLogins.map((entry) => {
                    const online = activeUsersMap.has(entry.id);
                    const banned = Boolean(bannedUsers && bannedUsers[entry.id]);
                    return (
                      <div
                        key={entry.id}
                        className={`p-3 rounded-xl flex items-center justify-between gap-2 text-xs ${darkTheme ? "bg-[#202b36]" : "bg-[#f1f3f5]"}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${online ? "bg-emerald-500" : "bg-slate-400"}`} />
                          <div className="min-w-0">
                            <div className="font-bold truncate">{entry.name}</div>
                            <div className={`text-[11px] flex items-center gap-1 ${tg.muted}`}>
                              <Clock className="w-3 h-3" />
                              {formatRelativeTime(entry.lastLoginAt)} önce
                            </div>
                          </div>
                        </div>
                        {entry.id !== myId && !banned && (
                          <button
                            type="button"
                            onClick={() => handleBanUser(entry)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold shrink-0"
                          >
                            Banla
                          </button>
                        )}
                      </div>
                    );
                  })
                )
              )}

              {adminTab === "bans" && (
                Object.keys(bannedUsers).length === 0 ? (
                  <p className={`text-xs text-center py-8 ${tg.muted}`}>
                    Engelli kullanıcı yok.
                  </p>
                ) : (
                  Object.values(bannedUsers).map((b) => (
                    <div
                      key={b.id}
                      className={`p-3 rounded-xl flex items-center justify-between gap-2 text-xs ${darkTheme ? "bg-[#202b36]" : "bg-[#f1f3f5]"}`}
                    >
                      <span className="font-bold truncate">{b.name}</span>
                      <button
                        type="button"
                        onClick={() => handleUnbanUser(b.id)}
                        className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                      >
                        Kaldır
                      </button>
                    </div>
                  ))
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
