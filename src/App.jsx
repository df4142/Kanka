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
  KeyRound,
} from "lucide-react";

const FIREBASE_CONFIG =
  typeof window !== "undefined" && window.__FIREBASE_CONFIG__
    ? window.__FIREBASE_CONFIG__
    : null;

const STORAGE_PREFIX = "kanka_tg_";
const DB_ROOT = "kanka";
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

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

function normalizeNick(name) {
  return String(name || "")
    .trim()
    .toLocaleLowerCase("tr");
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
  const [nickname, setNickname] = useState("");
  const [activeSessionNick, setActiveSessionNick] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(`${STORAGE_PREFIX}nickname`) || "";
  });

  const [passwordInput, setPasswordInput] = useState("");

  const [darkTheme, setDarkTheme] = useState(() => {
    if (typeof window === "undefined") return true;
    const saved = window.localStorage.getItem(`${STORAGE_PREFIX}dark_theme`);
    return saved === null ? true : saved === "1";
  });

  const [autoClearOnClose, setAutoClearOnClose] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(`${STORAGE_PREFIX}auto_clear_dm`) === "1";
  });

  const [storedFdAuth, setStoredFdAuth] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}fd_auth`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [userPasswords, setUserPasswords] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}user_pass`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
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
  const [adminTab, setAdminTab] = useState("chats");
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [storedSecretAuth, setStoredSecretAuth] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}secret_room_auth`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [secretModalOpen, setSecretModalOpen] = useState(false);
  const [secretPassInput, setSecretPassInput] = useState("");
  const [secretPassConfirm, setSecretPassConfirm] = useState("");
  const [secretError, setSecretError] = useState("");
  const [secretUnlocked, setSecretUnlocked] = useState(false);
  const [secretMessages, setSecretMessages] = useState([]);
  const [secretExpiredCount, setSecretExpiredCount] = useState(0);
  const [secretInput, setSecretInput] = useState("");

  const [onlineUsers, setOnlineUsers] = useState([]);
  const [directoryMap, setDirectoryMap] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}directory`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [loginHistoryMap, setLoginHistoryMap] = useState(() => {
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
  const [expiredNoticeCount, setExpiredNoticeCount] = useState(0);
  const [dmInput, setDmInput] = useState("");

  const dbRef = useRef(null);
  const dmBottomRef = useRef(null);
  const secretBottomRef = useRef(null);
  const seenMsgKeysRef = useRef(new Set());
  const initialThreadsLoadedRef = useRef(new Set());
  const purgeInFlightRef = useRef(new Set());
  const loggedSessionRef = useRef("");

  const effectiveNick = entered ? activeSessionNick : nickname;
  const isFdAdmin =
    entered && isReservedFdName(effectiveNick) && isFdAuthenticated;
  const isMyBanned = Boolean(bannedUsers && bannedUsers[myId]);
  const myDisplayNick = isFdAdmin ? "FD" : effectiveNick.trim() || "Kullanıcı";
  const myNormalizedNick = normalizeNick(myDisplayNick);

  const tg = useMemo(() => {
    if (darkTheme) {
      return {
        bg: "bg-[#0b131e] text-[#f5f5f5]",
        panel: "bg-[#17212b] text-[#f5f5f5]",
        header: "bg-[#17212b] border-[#0e1621] text-white",
        hover: "hover:bg-[#202b36]",
        activeRow: "bg-[#2b5278]",
        border: "border-[#0e1621]",
        divider: "border-[#232e3c]",
        input:
          "bg-[#242f3d] text-white placeholder-[#708499] border border-[#2f3d4f]",
        muted: "text-[#7f91a4]",
        chatBg: "bg-[#0e1621]",
        msgOut: "bg-[#2b87d1] text-white border border-[#4aa3eb]/40",
        msgIn: "bg-[#263849] text-[#f5f5f5] border border-[#3a5268]/50",
        accent: "bg-[#1d4ed8] hover:bg-[#1e40af] text-white",
        accentText: "text-[#60a5fa]",
      };
    }
    return {
      bg: "bg-[#eef2f6] text-[#111b21]",
      panel: "bg-white text-[#111b21]",
      header: "bg-[#1e3a5f] border-[#172d4a] text-white",
      hover: "hover:bg-[#f1f3f5]",
      activeRow: "bg-[#e6f0f8]",
      border: "border-[#e4e8ec]",
      divider: "border-[#e2e8f0]",
      input:
        "bg-[#f8fafc] text-[#111b21] placeholder-[#8292a0] border border-[#cbd5e1]",
      muted: "text-[#64748b]",
      chatBg: "bg-[#8db5c0]/30",
      msgOut: "bg-[#cdeffd] text-[#0c3547] border border-[#9adcf8]",
      msgIn: "bg-[#efe9ff] text-[#281b4c] border border-[#d6cbfa]",
      accent: "bg-[#1e3a5f] hover:bg-[#172d4a] text-white",
      accentText: "text-[#1e3a5f]",
    };
  }, [darkTheme]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (entered && activeSessionNick.trim()) {
      window.localStorage.setItem(`${STORAGE_PREFIX}nickname`, activeSessionNick);
    } else {
      window.localStorage.removeItem(`${STORAGE_PREFIX}nickname`);
    }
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
  }, [entered, activeSessionNick, darkTheme, autoClearOnClose, isFdAuthenticated]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      `${STORAGE_PREFIX}user_pass`,
      JSON.stringify(userPasswords)
    );
  }, [userPasswords]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      `${STORAGE_PREFIX}directory`,
      JSON.stringify(directoryMap)
    );
  }, [directoryMap]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      `${STORAGE_PREFIX}login_history`,
      JSON.stringify(loginHistoryMap)
    );
  }, [loginHistoryMap]);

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
      console.error("Not Defterim Firebase başlatılamadı:", err);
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

    const unsubSecretAuth = onValue(
      ref(dbRef.current, `${DB_ROOT}/secret_room_config`),
      (snap) => {
        const val = snap.val();
        if (val && val.passwordHash) {
          setStoredSecretAuth(val);
          if (typeof window !== "undefined") {
            window.localStorage.setItem(
              `${STORAGE_PREFIX}secret_room_auth`,
              JSON.stringify(val)
            );
          }
        }
      }
    );

    const unsubBans = onValue(ref(dbRef.current, `${DB_ROOT}/banned_users`), (snap) => {
      setBannedUsers(snap.val() || {});
    });

    const unsubDirectory = onValue(
      ref(dbRef.current, `${DB_ROOT}/directory`),
      (snap) => {
        const val = snap.val() || {};
        setDirectoryMap((prev) => ({ ...prev, ...val }));
      }
    );

    const unsubHistory = onValue(
      ref(dbRef.current, `${DB_ROOT}/login_history`),
      (snap) => {
        const val = snap.val() || {};
        setLoginHistoryMap((prev) => ({ ...prev, ...val }));
      }
    );

    return () => {
      unsubFdAuth();
      unsubSecretAuth();
      unsubBans();
      unsubDirectory();
      unsubHistory();
    };
  }, []);

  useEffect(() => {
    if (!isMyBanned || isFdAdmin) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/users/${myId}`));
    }
    setDmPeer(null);
    setSecretUnlocked(false);
    setActiveSessionNick("");
    setNickname("");
    setEntered(false);
    setLoginError("Erişim engellendi.");
  }, [isMyBanned, isFdAdmin, myId]);

  useEffect(() => {
    if (!entered) {
      loggedSessionRef.current = "";
      return;
    }
    const cleanNick = isReservedFdName(activeSessionNick)
      ? "FD"
      : activeSessionNick.trim();
    if (!cleanNick) return;

    const normKey = isReservedFdName(cleanNick) ? "fd" : normalizeNick(cleanNick);
    const loginTs = Date.now();
    const profileEntry = {
      id: normKey,
      ownerUid: myId,
      name: cleanNick,
      isAdmin: isFdAdmin,
      lastOnlineAt: loginTs,
    };

    setDirectoryMap((prev) => ({
      ...prev,
      [normKey]: { ...(prev[normKey] || {}), ...profileEntry },
    }));

    const sessionMarker = `${normKey}:${myId}:${entered}`;
    if (loggedSessionRef.current !== sessionMarker) {
      loggedSessionRef.current = sessionMarker;
      setLoginHistoryMap((prev) => {
        const existing = Array.isArray(prev[normKey]?.times)
          ? prev[normKey].times
          : [];
        return {
          ...prev,
          [normKey]: {
            key: normKey,
            name: cleanNick,
            isAdmin: isFdAdmin,
            times: [...existing, loginTs].slice(-100),
          },
        };
      });
      if (dbRef.current) {
        push(ref(dbRef.current, `${DB_ROOT}/login_history/${normKey}/times`), loginTs);
        set(ref(dbRef.current, `${DB_ROOT}/login_history/${normKey}/name`), cleanNick);
        set(ref(dbRef.current, `${DB_ROOT}/login_history/${normKey}/isAdmin`), isFdAdmin);
      }
    }

    if (dbRef.current) {
      const userRef = ref(dbRef.current, `${DB_ROOT}/users/${normKey}`);
      const dirRef = ref(dbRef.current, `${DB_ROOT}/directory/${normKey}`);

      set(userRef, profileEntry);
      set(dirRef, profileEntry);
      onDisconnect(userRef).remove();
      onDisconnect(dirRef).update({ lastOnlineAt: Date.now() });

      const unsubUsers = onValue(ref(dbRef.current, `${DB_ROOT}/users`), (snap) => {
        const val = snap.val() || {};
        const list = Object.values(val).filter((u) => u && u.id);
        setOnlineUsers(list);
        setDirectoryMap((prev) => {
          const next = { ...prev };
          list.forEach((u) => {
            const k = isReservedFdName(u.name) ? "fd" : normalizeNick(u.name || u.id);
            next[k] = {
              ...(next[k] || {}),
              id: k,
              ownerUid: u.ownerUid || u.id,
              name: isReservedFdName(u.name) ? "FD" : u.name,
              isAdmin: Boolean(u.isAdmin || isReservedFdName(u.name)),
              lastOnlineAt: u.lastOnlineAt || next[k]?.lastOnlineAt || Date.now(),
            };
          });
          return next;
        });
      });

      return () => unsubUsers();
    }
  }, [entered, activeSessionNick, isFdAdmin, myId]);

  function purgeExpiredMessagesAtPath(dbPath, noticePath, entries, currentNow) {
    if (!dbPath || !Array.isArray(entries) || entries.length === 0) return;
    const expired = entries.filter(
      (m) => m && m.ts && currentNow - Number(m.ts) >= ONE_HOUR_MS
    );
    if (expired.length === 0) return;

    let addedCount = 0;
    expired.forEach((m) => {
      const key = m.fbKey || m.id;
      if (!key || purgeInFlightRef.current.has(key)) return;
      purgeInFlightRef.current.add(key);
      addedCount += 1;
      if (dbRef.current) {
        remove(ref(dbRef.current, `${dbPath}/${key}`));
      }
    });

    if (addedCount > 0 && noticePath && dbRef.current) {
      push(ref(dbRef.current, noticePath), {
        count: addedCount,
        ts: currentNow,
      });
    }
  }

  useEffect(() => {
    if (!entered || !isFdAdmin || !dbRef.current) return;
    const unsubDms = onValue(ref(dbRef.current, `${DB_ROOT}/dms`), (snap) => {
      const val = snap.val() || {};
      const summary = {};
      Object.entries(val).forEach(([threadKey, msgsObj]) => {
        if (!msgsObj || typeof msgsObj !== "object") return;
        const list = Object.entries(msgsObj)
          .filter(([, v]) => Boolean(v))
          .map(([k, v]) => ({ fbKey: k, ...v }));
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

  useEffect(() => {
    if (!entered || !secretUnlocked) {
      setSecretMessages([]);
      setSecretExpiredCount(0);
      return;
    }
    if (!dbRef.current) return;

    const msgsRef = ref(dbRef.current, `${DB_ROOT}/secret_room/messages`);
    const noticeRef = ref(dbRef.current, `${DB_ROOT}/secret_room/expired_notices`);

    const unsubMsgs = onValue(msgsRef, (snap) => {
      const val = snap.val() || {};
      const entries = Object.entries(val)
        .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
        .sort((a, b) => (a.ts || 0) - (b.ts || 0));

      purgeExpiredMessagesAtPath(
        `${DB_ROOT}/secret_room/messages`,
        `${DB_ROOT}/secret_room/expired_notices`,
        entries,
        Date.now()
      );

      const active = entries.filter((m) => {
        const notExpired = !m?.ts || Date.now() - Number(m.ts) < ONE_HOUR_MS;
        const hiddenForMe = Boolean(m?.deletedFor && m.deletedFor[myId]);
        return notExpired && !hiddenForMe;
      });
      setSecretMessages(active.slice(-150));
    });

    const unsubNotices = onValue(noticeRef, (snap) => {
      const val = snap.val() || {};
      const total = Object.values(val).reduce(
        (acc, item) => acc + (Number(item?.count) || 1),
        0
      );
      setSecretExpiredCount(total);
    });

    return () => {
      unsubMsgs();
      unsubNotices();
    };
  }, [entered, secretUnlocked, myId, nowTick]);

  useEffect(() => {
    if (secretUnlocked && secretBottomRef.current) {
      secretBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [secretMessages, secretUnlocked]);

  const onlineMap = useMemo(() => {
    const map = new Map();
    onlineUsers.forEach((u) => {
      if (!u || !u.name) return;
      const uIsAdmin = Boolean(u.isAdmin || isReservedFdName(u.name));
      const key = uIsAdmin ? "fd" : normalizeNick(u.name);
      if (!key) return;
      const checkUid = u.ownerUid || u.id;
      if (!uIsAdmin && bannedUsers && bannedUsers[checkUid]) return;
      map.set(key, {
        ...u,
        id: key,
        name: uIsAdmin ? "FD" : u.name.trim(),
        isAdmin: uIsAdmin,
      });
    });
    if (entered && !isMyBanned && myDisplayNick && myNormalizedNick) {
      const selfKey = isFdAdmin ? "fd" : myNormalizedNick;
      map.set(selfKey, {
        id: selfKey,
        ownerUid: myId,
        name: myDisplayNick,
        isAdmin: isFdAdmin,
        lastOnlineAt: directoryMap[selfKey]?.lastOnlineAt || Date.now(),
      });
    }
    return map;
  }, [
    onlineUsers,
    bannedUsers,
    entered,
    isMyBanned,
    myDisplayNick,
    myNormalizedNick,
    isFdAdmin,
    myId,
    directoryMap,
  ]);

  const knownPeers = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase("tr");
    const merged = new Map();

    Object.values(directoryMap || {}).forEach((entry) => {
      if (!entry || !entry.name) return;
      const entryIsAdmin = Boolean(entry.isAdmin || isReservedFdName(entry.name));
      const key = entryIsAdmin ? "fd" : normalizeNick(entry.name);
      if (!key) return;
      if (myNormalizedNick && key === myNormalizedNick) return;

      const checkUid = entry.ownerUid || entry.id;
      if (!entryIsAdmin && bannedUsers && bannedUsers[checkUid]) return;

      const isOnline = onlineMap.has(key);
      const liveUser = onlineMap.get(key);
      const prevRecord = merged.get(key);
      const candidateTs = Number(
        (isOnline ? liveUser?.lastOnlineAt : null) ||
          entry.lastOnlineAt ||
          0
      );
      const nextTs = Math.max(prevRecord?.lastOnlineAt || 0, candidateTs);

      merged.set(key, {
        id: key,
        ownerUid: liveUser?.ownerUid || entry.ownerUid || key,
        name: entryIsAdmin ? "FD" : (liveUser?.name || entry.name).trim(),
        isAdmin: entryIsAdmin,
        isOnline: Boolean(prevRecord?.isOnline || isOnline),
        lastOnlineAt: nextTs,
      });
    });

    onlineMap.forEach((u, key) => {
      if (myNormalizedNick && key === myNormalizedNick) return;
      const uIsAdmin = Boolean(u.isAdmin || isReservedFdName(u.name));
      const prevRecord = merged.get(key);
      const nextTs = Math.max(
        prevRecord?.lastOnlineAt || 0,
        Number(u.lastOnlineAt || Date.now())
      );
      merged.set(key, {
        id: key,
        ownerUid: u.ownerUid || key,
        name: uIsAdmin ? "FD" : (u.name || "").trim(),
        isAdmin: uIsAdmin,
        isOnline: true,
        lastOnlineAt: nextTs,
      });
    });

    return Array.from(merged.values())
      .filter((u) =>
        q ? (u.name || "").toLocaleLowerCase("tr").includes(q) : true
      )
      .sort((a, b) => {
        if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        return Number(b.lastOnlineAt || 0) - Number(a.lastOnlineAt || 0);
      });
  }, [directoryMap, onlineMap, bannedUsers, myNormalizedNick, searchQuery]);

  const allLoginRecords = useMemo(() => {
    const cutoff = nowTick - TWENTY_FOUR_HOURS_MS;
    const byKey = new Map();

    Object.entries(loginHistoryMap || {}).forEach(([rawKey, rec]) => {
      if (!rec || typeof rec !== "object") return;
      const isAdm = Boolean(rec.isAdmin || isReservedFdName(rec.name) || rawKey === "fd");
      const key = isAdm ? "fd" : normalizeNick(rec.name || rawKey);
      if (!key) return;
      const rawTimes = rec.times
        ? Array.isArray(rec.times)
          ? rec.times
          : Object.values(rec.times)
        : [];
      const validTimes = rawTimes
        .map((t) => Number(t))
        .filter((t) => Number.isFinite(t) && t >= cutoff)
        .sort((a, b) => b - a);

      const current = byKey.get(key) || {
        key,
        name: isAdm ? "FD" : (rec.name || key).trim(),
        isAdmin: isAdm,
        times: [],
      };
      current.times = Array.from(new Set([...current.times, ...validTimes])).sort(
        (a, b) => b - a
      );
      byKey.set(key, current);
    });

    Object.values(directoryMap || {}).forEach((entry) => {
      if (!entry || !entry.name) return;
      const isAdm = Boolean(entry.isAdmin || isReservedFdName(entry.name));
      const key = isAdm ? "fd" : normalizeNick(entry.name);
      if (!key) return;
      const ts = Number(entry.lastOnlineAt || 0);
      if (!byKey.has(key)) {
        byKey.set(key, {
          key,
          name: isAdm ? "FD" : entry.name.trim(),
          isAdmin: isAdm,
          times: ts >= cutoff ? [ts] : [],
        });
      } else if (ts >= cutoff) {
        const cur = byKey.get(key);
        cur.times = Array.from(new Set([ts, ...cur.times])).sort((a, b) => b - a);
      }
    });

    return Array.from(byKey.values())
      .filter((r) => r.times.length > 0 || onlineMap.has(r.key))
      .sort((a, b) => Number(b.times[0] || 0) - Number(a.times[0] || 0));
  }, [loginHistoryMap, directoryMap, onlineMap, nowTick]);

  const userNameById = useMemo(() => {
    const map = {};
    Object.values(directoryMap || {}).forEach((e) => {
      if (e && e.id) map[e.id] = e.name || e.id;
    });
    onlineMap.forEach((u, id) => {
      map[id] = u.name || id;
    });
    return map;
  }, [directoryMap, onlineMap]);

  useEffect(() => {
    if (!entered || !dbRef.current || knownPeers.length === 0) return;

    const unsubs = knownPeers.map((peer) => {
      const threadKey = buildDmThreadKey(myId, peer.id);
      const threadRef = ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`);

      return onValue(threadRef, (snap) => {
        const val = snap.val() || {};
        const entries = Object.entries(val)
          .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
          .sort((a, b) => (a.ts || 0) - (b.ts || 0));

        purgeExpiredMessagesAtPath(
          `${DB_ROOT}/dms/${threadKey}`,
          `${DB_ROOT}/expired_notices/${threadKey}`,
          entries,
          Date.now()
        );

        const validEntries = entries.filter((m) => {
          const notExpired = !m?.ts || Date.now() - Number(m.ts) < ONE_HOUR_MS;
          const hiddenForMe = Boolean(m?.deletedFor && m.deletedFor[myId]);
          return notExpired && !hiddenForMe;
        });

        if (validEntries.length > 0) {
          const last = validEntries[validEntries.length - 1];
          setLastMsgByPeer((prev) => ({ ...prev, [peer.id]: last }));
        } else {
          setLastMsgByPeer((prev) => {
            const next = { ...prev };
            delete next[peer.id];
            return next;
          });
        }

        if (!initialThreadsLoadedRef.current.has(threadKey)) {
          initialThreadsLoadedRef.current.add(threadKey);
          validEntries.forEach((m) => {
            const k = m.fbKey || m.id;
            if (k) seenMsgKeysRef.current.add(k);
          });
          return;
        }

        validEntries.forEach((m) => {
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
  }, [entered, knownPeers, myId, dmPeer]);

  useEffect(() => {
    if (!entered || !dmPeer || !dmPeer.id) {
      setDmMessages([]);
      setExpiredNoticeCount(0);
      return;
    }
    if (!dbRef.current) return;

    const threadKey = buildDmThreadKey(myId, dmPeer.id);
    const threadRef = ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`);
    const expiredRef = ref(
      dbRef.current,
      `${DB_ROOT}/expired_notices/${threadKey}`
    );

    const unsubMsgs = onValue(threadRef, (snap) => {
      const val = snap.val() || {};
      const entries = Object.entries(val)
        .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
        .sort((a, b) => (a.ts || 0) - (b.ts || 0));

      purgeExpiredMessagesAtPath(
        `${DB_ROOT}/dms/${threadKey}`,
        `${DB_ROOT}/expired_notices/${threadKey}`,
        entries,
        Date.now()
      );
      const active = entries.filter((m) => {
        const notExpired = !m?.ts || Date.now() - Number(m.ts) < ONE_HOUR_MS;
        const hiddenForMe = Boolean(m?.deletedFor && m.deletedFor[myId]);
        return notExpired && !hiddenForMe;
      });
      setDmMessages(active.slice(-150));
    });

    const unsubExpired = onValue(expiredRef, (snap) => {
      const val = snap.val() || {};
      const total = Object.values(val).reduce(
        (acc, item) => acc + (Number(item?.count) || 1),
        0
      );
      setExpiredNoticeCount(total);
    });

    return () => {
      unsubMsgs();
      unsubExpired();
    };
  }, [entered, dmPeer, myId, nowTick]);

  useEffect(() => {
    if (dmPeer && dmBottomRef.current) {
      dmBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [dmMessages, dmPeer]);

  function handleEnter(e) {
    if (e) e.preventDefault();
    const cleanNick = nickname.trim();
    const pass = passwordInput.trim();

    if (!cleanNick) {
      setLoginError("Kullanıcı adı gerekli.");
      return;
    }
    if (pass.length < 4) {
      setLoginError("Şifre en az 4 karakter olmalıdır.");
      return;
    }
    if (isMyBanned && !isReservedFdName(cleanNick)) {
      setLoginError("Bu hesap erişime kapatılmıştır.");
      return;
    }

    if (isReservedFdName(cleanNick)) {
      const incomingHash = hashSecret(pass);
      if (!storedFdAuth || !storedFdAuth.passwordHash) {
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
        setPasswordInput("");
        setActiveSessionNick("FD");
        setNickname("");
        setIsFdAuthenticated(true);
        setLoginError("");
        setEntered(true);
        return;
      }
      if (incomingHash !== storedFdAuth.passwordHash) {
        setLoginError("Hatalı şifre.");
        return;
      }
      setPasswordInput("");
      setActiveSessionNick("FD");
      setNickname("");
      setIsFdAuthenticated(true);
      setLoginError("");
      setEntered(true);
      return;
    }

    const userKey = normalizeNick(cleanNick);
    const incomingUserHash = hashSecret(pass);
    const existingHash = userPasswords[userKey];

    if (existingHash && existingHash !== incomingUserHash) {
      setLoginError("Hatalı şifre.");
      return;
    }

    if (!existingHash) {
      setUserPasswords((prev) => ({ ...prev, [userKey]: incomingUserHash }));
    }

    setPasswordInput("");
    setIsFdAuthenticated(false);
    setActiveSessionNick(cleanNick);
    setNickname("");
    setLoginError("");
    setEntered(true);
  }

  function handleLogout() {
    const normKey = isFdAdmin ? "fd" : myNormalizedNick;
    if (dbRef.current && normKey) {
      remove(ref(dbRef.current, `${DB_ROOT}/users/${normKey}`));
      set(
        ref(dbRef.current, `${DB_ROOT}/directory/${normKey}/lastOnlineAt`),
        Date.now()
      );
    }
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(`${STORAGE_PREFIX}nickname`);
      window.localStorage.setItem(`${STORAGE_PREFIX}entered`, "0");
    }
    setActiveSessionNick("");
    setNickname("");
    setPasswordInput("");
    setLoginError("");
    setDmPeer(null);
    setSecretUnlocked(false);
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
      ? `Not Defterim'e gel, sohbet edelim: ${shareUrl}`
      : "Not Defterim'e gel, sohbet edelim.";
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedInvite(true);
    setToast("Bağlantı kopyalandı.");
    setTimeout(() => setCopiedInvite(false), 2000);
  }

  function openDm(peer) {
    if (!peer) return;
    setSecretUnlocked(false);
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

  function handleOpenSecretMenu() {
    setDrawerOpen(false);
    setSecretPassInput("");
    setSecretPassConfirm("");
    setSecretError("");
    if (secretUnlocked) {
      setDmPeer(null);
      return;
    }
    setSecretModalOpen(true);
  }

  function handleVerifySecretPass(e) {
    if (e) e.preventDefault();
    const pass = secretPassInput.trim();
    if (pass.length < 4) {
      setSecretError("Şifre en az 4 karakter olmalıdır.");
      return;
    }
    const incomingHash = hashSecret(pass);

    if (!storedSecretAuth || !storedSecretAuth.passwordHash) {
      if (secretPassConfirm.trim() !== pass) {
        setSecretError("Şifre tekrarı eşleşmiyor.");
        return;
      }
      const rec = {
        passwordHash: incomingHash,
        createdBy: myDisplayNick,
        createdAt: Date.now(),
      };
      setStoredSecretAuth(rec);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          `${STORAGE_PREFIX}secret_room_auth`,
          JSON.stringify(rec)
        );
      }
      if (dbRef.current) {
        set(ref(dbRef.current, `${DB_ROOT}/secret_room_config`), rec);
      }
      setDmPeer(null);
      setSecretUnlocked(true);
      setSecretModalOpen(false);
      setSecretPassInput("");
      setSecretPassConfirm("");
      setSecretError("");
      setToast("Şifre güncellendi.");
      return;
    }

    if (incomingHash !== storedSecretAuth.passwordHash) {
      setSecretError("Hatalı şifre.");
      return;
    }

    setDmPeer(null);
    setSecretUnlocked(true);
    setSecretModalOpen(false);
    setSecretPassInput("");
    setSecretPassConfirm("");
    setSecretError("");
  }

  function handleSendSecretMsg(e) {
    e.preventDefault();
    if (!secretUnlocked || !secretInput.trim()) return;
    const clean = secretInput.trim();
    setSecretInput("");
    const senderLabel = isReservedFdName(activeSessionNick)
      ? "FD"
      : activeSessionNick.trim() || "Kullanıcı";
    const msg = {
      id: "sec_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
      senderId: myId,
      senderName: senderLabel,
      text: clean,
      ts: Date.now(),
    };
    if (dbRef.current) {
      push(ref(dbRef.current, `${DB_ROOT}/secret_room/messages`), msg);
    } else {
      setSecretMessages((prev) => [...prev.slice(-149), msg]);
    }
  }

  function handleDeleteSecretMsg(msg) {
    if (!msg) return;
    const key = msg.fbKey || msg.id;
    const isUnderOneHour = !msg.ts || Date.now() - Number(msg.ts) < ONE_HOUR_MS;
    if (key && dbRef.current) {
      if (isUnderOneHour) {
        set(
          ref(
            dbRef.current,
            `${DB_ROOT}/secret_room/messages/${key}/deletedFor/${myId}`
          ),
          true
        );
      } else {
        remove(ref(dbRef.current, `${DB_ROOT}/secret_room/messages/${key}`));
      }
    }
    setSecretMessages((prev) =>
      prev.filter((item) => (item.fbKey || item.id) !== key)
    );
    setToast("Mesaj silindi.");
  }

  function handleClearSecretRoom() {
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/secret_room/messages`));
      remove(ref(dbRef.current, `${DB_ROOT}/secret_room/expired_notices`));
    }
    setSecretMessages([]);
    setSecretExpiredCount(0);
    setToast("Temizlendi.");
  }

  function handleDeleteSingleMessage(msg) {
    if (!dmPeer || !dmPeer.id || !msg) return;
    const threadKey = buildDmThreadKey(myId, dmPeer.id);
    const key = msg.fbKey || msg.id;
    const isUnderOneHour = !msg.ts || Date.now() - Number(msg.ts) < ONE_HOUR_MS;
    if (key && dbRef.current) {
      if (isUnderOneHour) {
        set(
          ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}/${key}/deletedFor/${myId}`),
          true
        );
      } else {
        remove(ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}/${key}`));
      }
    }
    setDmMessages((prev) =>
      prev.filter((item) => (item.fbKey || item.id) !== key)
    );
    setToast("Mesaj silindi.");
  }

  function deleteThreadByKey(threadKey, label = "Sohbet") {
    if (!threadKey) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`));
      remove(ref(dbRef.current, `${DB_ROOT}/expired_notices/${threadKey}`));
    }
    if (dmPeer && buildDmThreadKey(myId, dmPeer.id) === threadKey) {
      setDmMessages([]);
      setExpiredNoticeCount(0);
    }
    setToast(`${label} temizlendi.`);
  }

  function handleClearAllThreads() {
    if (!isFdAdmin) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/dms`));
      remove(ref(dbRef.current, `${DB_ROOT}/expired_notices`));
    }
    setAllDmMeta({});
    setDmMessages([]);
    setExpiredNoticeCount(0);
    setToast("Tüm sohbetler silindi.");
  }

  function handleCloseDm() {
    if (dmPeer && autoClearOnClose) {
      const threadKey = buildDmThreadKey(myId, dmPeer.id);
      if (dbRef.current) {
        remove(ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`));
        remove(ref(dbRef.current, `${DB_ROOT}/expired_notices/${threadKey}`));
      }
      setDmMessages([]);
      setExpiredNoticeCount(0);
      setToast("Sohbet kapatılırken silindi.");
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
      senderName: myDisplayNick,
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
    if (!isFdAdmin || !target || !target.id) return;
    const targetUid = target.ownerUid || target.id;
    if (targetUid === myId || target.isAdmin) return;
    const rec = {
      id: targetUid,
      name: target.name || "Kullanıcı",
      bannedAt: Date.now(),
    };
    setBannedUsers((prev) => ({ ...prev, [targetUid]: rec }));
    if (dbRef.current) {
      set(ref(dbRef.current, `${DB_ROOT}/banned_users/${targetUid}`), rec);
      remove(ref(dbRef.current, `${DB_ROOT}/users/${target.id}`));
    }
    setToast(`${rec.name} engellendi.`);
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
    setToast("Engel kaldırıldı.");
  }

  function formatThreadLabel(threadKey) {
    const parts = String(threadKey || "").split("__");
    if (parts.length !== 2) return threadKey;
    const a = userNameById[parts[0]] || parts[0];
    const b = userNameById[parts[1]] || parts[1];
    return `${a} ↔ ${b}`;
  }

  const totalOnline = onlineMap.size;
  const hasRightPaneActive = Boolean(dmPeer || secretUnlocked);
  const dmMetaList = useMemo(
    () =>
      Object.values(allDmMeta || {}).sort(
        (a, b) => Number(b.lastTs || 0) - Number(a.lastTs || 0)
      ),
    [allDmMeta]
  );

  if (!entered) {
    return (
      <div className={`min-h-[100dvh] ${tg.bg} flex flex-col justify-between p-3.5`}>
        <header className="w-full max-w-md mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className={`w-4 h-4 ${tg.accentText}`} />
            <span className="font-bold text-sm tracking-wide uppercase">
              Not Defterim
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDarkTheme((d) => !d)}
            className={`p-2 rounded-lg border ${tg.divider} ${tg.panel}`}
            title="Tema"
          >
            {darkTheme ? (
              <Sun className="w-4 h-4 text-amber-300" />
            ) : (
              <Moon className="w-4 h-4 text-[#1e3a5f]" />
            )}
          </button>
        </header>

        <main className="w-full max-w-sm mx-auto my-auto">
          <div
            className={`${tg.panel} rounded-2xl shadow-xl border ${tg.divider} p-5 space-y-4`}
          >
            <div className="flex items-center gap-3 pb-2.5 border-b border-white/10">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  darkTheme
                    ? "bg-[#1e3a5f] text-sky-300"
                    : "bg-[#eef2f6] text-[#1e3a5f]"
                }`}
              >
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight">Not Defterim</h1>
                <p className={`text-xs ${tg.muted}`}>Kullanıcı Girişi</p>
              </div>
            </div>

            <form onSubmit={handleEnter} className="space-y-3.5">
              <div className="space-y-1">
                <label className={`block text-xs font-semibold ${tg.muted}`}>
                  Kullanıcı Adı
                </label>
                <input
                  type="text"
                  maxLength={20}
                  autoComplete="off"
                  value={nickname}
                  onChange={(e) => {
                    setNickname(e.target.value);
                    if (loginError) setLoginError("");
                  }}
                  placeholder="Kullanıcı adınız"
                  className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#2563eb] transition ${tg.input}`}
                />
              </div>

              <div className="space-y-1">
                <label className={`block text-xs font-semibold ${tg.muted}`}>
                  Şifre
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    if (loginError) setLoginError("");
                  }}
                  placeholder="••••••••"
                  className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#2563eb] transition ${tg.input}`}
                />
              </div>

              {loginError && (
                <div className="text-xs font-medium text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2 text-center">
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                className={`w-full py-2.5 rounded-lg font-semibold text-sm shadow transition ${tg.accent}`}
              >
                Giriş Yap
              </button>
            </form>
          </div>
        </main>

        <footer className={`w-full max-w-md mx-auto text-center text-[11px] ${tg.muted}`}>
          Not Defterim
        </footer>
      </div>
    );
  }

  return (
    <div className={`h-[100dvh] w-full overflow-hidden flex flex-col ${tg.bg}`}>
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[70] bg-black/80 text-white text-xs font-medium px-3.5 py-1.5 rounded-full shadow-lg">
          {toast}
        </div>
      )}

      {messageAlert && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[60] w-[92%] max-w-md bg-[#2481cc] text-white rounded-2xl px-3.5 py-2.5 shadow-xl flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => openDm(messageAlert.peer)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <Bell className="w-4 h-4 shrink-0 text-amber-200" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">
                {messageAlert.peer.name}
              </div>
              <div className="text-[11px] text-white/90 truncate">
                {messageAlert.text}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMessageAlert(null)}
            className="text-white/80 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <aside
          className={`${
            hasRightPaneActive ? "hidden md:flex" : "flex"
          } flex-col w-full md:w-[340px] lg:w-[380px] shrink-0 ${tg.panel} border-r ${tg.divider}`}
        >
          <header
            className={`h-12 px-2.5 flex items-center justify-between gap-2 shrink-0 ${tg.header}`}
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="p-1.5 rounded-full hover:bg-white/10 transition"
                title="Menü"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-bold text-base tracking-tight">Not Defterim</span>
              {isFdAdmin && (
                <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black">
                  FD
                </span>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              {isFdAdmin && (
                <button
                  type="button"
                  onClick={() => setShowAdminModal(true)}
                  className="p-1.5 rounded-full hover:bg-white/10 transition"
                  title="FD Yönetim"
                >
                  <Shield className="w-4 h-4 text-amber-300" />
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyInvite}
                className="p-1.5 rounded-full hover:bg-white/10 transition"
                title="Bağlantıyı Kopyala"
              >
                {copiedInvite ? (
                  <Check className="w-4 h-4 text-emerald-300" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </header>

          <div className={`p-2 border-b ${tg.divider}`}>
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full ${tg.input}`}
            >
              <Search className={`w-4 h-4 shrink-0 ${tg.muted}`} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ara..."
                className="w-full bg-transparent text-xs outline-none"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery("")}>
                  <X className={`w-4 h-4 ${tg.muted}`} />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {knownPeers.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full px-6 text-center space-y-3">
                <div
                  className={`w-14 h-14 rounded-full flex items-center justify-center ${
                    darkTheme ? "bg-[#202b36]" : "bg-[#e8f4fc]"
                  }`}
                >
                  <Users className={`w-7 h-7 ${tg.accentText}`} />
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 shadow ${tg.accent}`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{copiedInvite ? "Kopyalandı" : "Bağlantıyı Kopyala"}</span>
                </button>
              </div>
            ) : (
              knownPeers.map((peer) => {
                const unread = unreadByPeer[peer.id] || 0;
                const lastMsg = lastMsgByPeer[peer.id];
                const isSelected = dmPeer && dmPeer.id === peer.id;
                const presenceLabel = peer.isOnline
                  ? `çevrimiçi • ${formatClock(peer.lastOnlineAt)}`
                  : `son çevrimiçi: ${formatClock(peer.lastOnlineAt)}`;

                return (
                  <button
                    key={peer.id}
                    type="button"
                    onClick={() => openDm(peer)}
                    className={`w-full px-3 py-2.5 flex items-center gap-2.5 text-left transition border-b ${tg.divider} ${
                      isSelected ? tg.activeRow : tg.hover
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`w-11 h-11 rounded-full ${getAvatarColor(
                          peer.name
                        )} flex items-center justify-center text-white font-bold text-xs shadow-sm`}
                      >
                        {getInitials(peer.name)}
                      </div>
                      <span
                        className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#17212b] ${
                          peer.isOnline ? "bg-emerald-500" : "bg-slate-400"
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-sm truncate">
                            {peer.name}
                          </span>
                          {peer.isAdmin && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 text-[9px] font-black">
                              FD
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[11px] shrink-0 ${
                            isSelected && darkTheme ? "text-white/80" : tg.muted
                          }`}
                        >
                          {lastMsg
                            ? formatClock(lastMsg.ts)
                            : formatClock(peer.lastOnlineAt)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p
                          className={`text-xs truncate ${
                            isSelected && darkTheme ? "text-white/80" : tg.muted
                          }`}
                        >
                          {lastMsg
                            ? `${lastMsg.senderId === myId ? "Sen: " : ""}${
                                lastMsg.text
                              }`
                            : presenceLabel}
                        </p>
                        {unread > 0 && (
                          <span className="min-w-[18px] h-4 px-1 rounded-full bg-[#2481cc] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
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

        <main
          className={`${
            hasRightPaneActive ? "flex" : "hidden md:flex"
          } flex-1 min-h-0 flex-col ${tg.chatBg}`}
        >
          {secretUnlocked ? (
            <>
              <header
                className={`h-12 px-2.5 flex items-center justify-between gap-2 shrink-0 ${tg.header} shadow-sm`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSecretUnlocked(false)}
                    className="p-1.5 rounded-full hover:bg-white/10 transition md:hidden"
                    title="Geri"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-8 h-8 rounded-full bg-[#2481cc] text-white flex items-center justify-center font-bold shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate leading-tight">
                      Şifre Ayarları
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearSecretRoom}
                    className="p-1.5 rounded-full hover:bg-white/10 transition"
                    title="Tümünü Temizle"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSecretUnlocked(false)}
                    className="p-1.5 rounded-full hover:bg-white/10 transition"
                    title="Kapat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </header>

              <div className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-5 py-2.5 space-y-2">
                {secretExpiredCount > 0 && (
                  <div className="flex justify-center">
                    <div
                      className={`px-3 py-1 rounded-xl text-[11px] italic ${
                        darkTheme
                          ? "bg-[#182533] text-[#9fb1c4]"
                          : "bg-white/85 text-[#475569]"
                      }`}
                    >
                      {secretExpiredCount} mesaj zaman aşımı nedeniyle silindi
                    </div>
                  </div>
                )}

                {secretMessages.length === 0 ? (
                  <div className="h-full flex items-center justify-center">
                    <div
                      className={`px-3.5 py-1.5 rounded-2xl text-xs shadow-sm ${
                        darkTheme
                          ? "bg-[#182533] text-[#7f91a4]"
                          : "bg-white/80 text-[#556]"
                      }`}
                    >
                      Mesaj yok
                    </div>
                  </div>
                ) : (
                  secretMessages.map((m) => {
                    const mine = m.senderId === myId;
                    const authorLabel =
                      (m.senderName && String(m.senderName).trim()) ||
                      (mine ? myDisplayNick : "Kullanıcı");
                    return (
                      <div
                        key={m.fbKey || m.id}
                        className={`flex items-center gap-1.5 ${
                          mine ? "justify-end" : "justify-start"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleDeleteSecretMsg(m)}
                          className={`p-1 rounded-full transition opacity-70 hover:opacity-100 ${
                            mine ? "order-1" : "order-2"
                          } ${
                            darkTheme
                              ? "hover:bg-white/10 text-[#9fb1c4]"
                              : "hover:bg-black/10 text-[#475569]"
                          }`}
                          title="Mesajı Sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <div
                          className={`${
                            mine ? "order-2" : "order-1"
                          } max-w-[78%] sm:max-w-[65%] px-3 py-1.5 rounded-2xl shadow-sm text-sm leading-snug ${
                            mine
                              ? `${tg.msgOut} rounded-br-sm`
                              : `${tg.msgIn} rounded-bl-sm`
                          }`}
                        >
                          <div className="text-[10px] font-bold opacity-85 mb-0.5">
                            {authorLabel}
                          </div>
                          <div className="break-words whitespace-pre-wrap">
                            {m.text}
                          </div>
                          <div
                            className={`flex items-center justify-end gap-1 text-[10px] mt-0.5 ${
                              mine
                                ? darkTheme
                                  ? "text-white/75"
                                  : "text-[#175975]"
                                : darkTheme
                                ? "text-[#b6cce0]"
                                : "text-[#58448c]"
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
                <div ref={secretBottomRef} />
              </div>

              <form
                onSubmit={handleSendSecretMsg}
                className={`p-2 sm:px-3.5 flex items-center gap-2 shrink-0 border-t ${tg.divider} ${tg.panel}`}
              >
                <input
                  type="text"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="Mesaj yaz..."
                  className={`flex-1 px-3.5 py-2 rounded-full text-sm outline-none ${tg.input}`}
                />
                <button
                  type="submit"
                  disabled={!secretInput.trim()}
                  className="w-9 h-9 rounded-full bg-[#2481cc] hover:bg-[#1e70b3] disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition shadow"
                >
                  <Send className="w-4 h-4 -ml-0.5" />
                </button>
              </form>
            </>
          ) : dmPeer ? (
            <>
              <header
                className={`h-12 px-2.5 flex items-center justify-between gap-2 shrink-0 ${tg.header} shadow-sm`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={handleCloseDm}
                    className="p-1.5 rounded-full hover:bg-white/10 transition md:hidden"
                    title="Geri"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div
                    className={`w-8 h-8 rounded-full ${getAvatarColor(
                      dmPeer.name
                    )} flex items-center justify-center text-white font-bold text-xs shrink-0`}
                  >
                    {getInitials(dmPeer.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate leading-tight flex items-center gap-1.5">
                      <span>{dmPeer.name}</span>
                      {dmPeer.isAdmin && (
                        <span className="px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 text-[9px] font-black">
                          FD
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-white/75 truncate leading-tight">
                      {dmPeer.isOnline
                        ? `çevrimiçi (${formatClock(dmPeer.lastOnlineAt)})`
                        : `son çevrimiçi: ${formatClock(dmPeer.lastOnlineAt)}`}
                      {autoClearOnClose ? " • kapatınca sil" : ""}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {isFdAdmin && !dmPeer.isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleBanUser(dmPeer)}
                      className="p-1.5 rounded-full hover:bg-white/10 transition text-rose-300"
                      title="Engelle"
                    >
                      <Ban className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      deleteThreadByKey(buildDmThreadKey(myId, dmPeer.id), dmPeer.name)
                    }
                    className="p-1.5 rounded-full hover:bg-white/10 transition"
                    title="Tümünü Sil"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseDm}
                    className="p-1.5 rounded-full hover:bg-white/10 transition hidden md:block"
                    title="Kapat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </header>

              <div className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-5 py-2.5 space-y-2">
                {expiredNoticeCount > 0 && (
                  <div className="flex justify-center">
                    <div
                      className={`px-3 py-1 rounded-xl text-[11px] italic ${
                        darkTheme
                          ? "bg-[#182533] text-[#9fb1c4]"
                          : "bg-white/85 text-[#475569]"
                      }`}
                    >
                      {expiredNoticeCount} mesaj zaman aşımı nedeniyle silindi
                    </div>
                  </div>
                )}

                {dmMessages.length === 0 ? (
                  <div className="h-full flex items-center justify-center">
                    <div
                      className={`px-3.5 py-1.5 rounded-2xl text-xs shadow-sm ${
                        darkTheme
                          ? "bg-[#182533] text-[#7f91a4]"
                          : "bg-white/80 text-[#556]"
                      }`}
                    >
                      Mesaj yok
                    </div>
                  </div>
                ) : (
                  dmMessages.map((m) => {
                    const mine = m.senderId === myId;
                    return (
                      <div
                        key={m.fbKey || m.id}
                        className={`flex items-center gap-1.5 ${
                          mine ? "justify-end" : "justify-start"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleDeleteSingleMessage(m)}
                          className={`p-1 rounded-full transition opacity-70 hover:opacity-100 ${
                            mine ? "order-1" : "order-2"
                          } ${
                            darkTheme
                              ? "hover:bg-white/10 text-[#9fb1c4]"
                              : "hover:bg-black/10 text-[#475569]"
                          }`}
                          title="Mesajı Sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <div
                          className={`${
                            mine ? "order-2" : "order-1"
                          } max-w-[78%] sm:max-w-[65%] px-3 py-1.5 rounded-2xl shadow-sm text-sm leading-snug ${
                            mine
                              ? `${tg.msgOut} rounded-br-sm`
                              : `${tg.msgIn} rounded-bl-sm`
                          }`}
                        >
                          <div className="break-words whitespace-pre-wrap">
                            {m.text}
                          </div>
                          <div
                            className={`flex items-center justify-end gap-1 text-[10px] mt-0.5 ${
                              mine
                                ? darkTheme
                                  ? "text-white/75"
                                  : "text-[#175975]"
                                : darkTheme
                                ? "text-[#b6cce0]"
                                : "text-[#58448c]"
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

              <form
                onSubmit={handleSendDm}
                className={`p-2 sm:px-3.5 flex items-center gap-2 shrink-0 border-t ${tg.divider} ${tg.panel}`}
              >
                <input
                  type="text"
                  value={dmInput}
                  onChange={(e) => setDmInput(e.target.value)}
                  placeholder="Mesaj yaz..."
                  className={`flex-1 px-3.5 py-2 rounded-full text-sm outline-none ${tg.input}`}
                />
                <button
                  type="submit"
                  disabled={!dmInput.trim()}
                  className="w-9 h-9 rounded-full bg-[#2481cc] hover:bg-[#1e70b3] disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition shadow"
                >
                  <Send className="w-4 h-4 -ml-0.5" />
                </button>
              </form>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div className="w-14 h-14 rounded-full bg-black/20 flex items-center justify-center">
                <MessageSquare className="w-7 h-7 text-white/70" />
              </div>
            </div>
          )}
        </main>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            className={`relative w-72 max-w-[82%] h-full ${tg.panel} shadow-2xl flex flex-col z-10`}
          >
            <div className={`p-4 ${tg.header} space-y-2.5`}>
              <div className="flex items-center justify-between">
                <div
                  className={`w-12 h-12 rounded-full ${getAvatarColor(
                    myDisplayNick
                  )} flex items-center justify-center text-white font-bold text-base shadow`}
                >
                  {getInitials(myDisplayNick)}
                </div>
                <button
                  type="button"
                  onClick={() => setDarkTheme((d) => !d)}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20"
                  title="Tema Değiştir"
                >
                  {darkTheme ? (
                    <Sun className="w-4 h-4" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>
              </div>
              <div>
                <div className="font-bold text-sm flex items-center gap-1.5">
                  {myDisplayNick}
                  {isFdAdmin && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black">
                      FD
                    </span>
                  )}
                </div>
                <div className="text-xs text-white/75">{totalOnline} aktif</div>
              </div>
            </div>

            <div className="flex-1 py-1.5 space-y-0.5 text-sm">
              <button
                type="button"
                onClick={handleOpenSecretMenu}
                className={`w-full px-4 py-2.5 flex items-center gap-3 font-medium text-left ${tg.hover}`}
              >
                <KeyRound className={`w-4 h-4 ${tg.muted}`} />
                <span>Şifre Değiştir</span>
              </button>

              <label
                className={`w-full px-4 py-2.5 flex items-center justify-between cursor-pointer ${tg.hover}`}
              >
                <span className="flex items-center gap-3 font-medium">
                  <Trash2 className={`w-4 h-4 ${tg.muted}`} />
                  Kapatınca sil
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
                  className={`w-full px-4 py-2.5 flex items-center gap-3 font-medium text-left ${tg.hover}`}
                >
                  <Shield className="w-4 h-4 text-amber-400" />
                  <span>FD Yönetim</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  handleCopyInvite();
                  setDrawerOpen(false);
                }}
                className={`w-full px-4 py-2.5 flex items-center gap-3 font-medium text-left ${tg.hover}`}
              >
                <Share2 className={`w-4 h-4 ${tg.muted}`} />
                <span>Bağlantıyı Kopyala</span>
              </button>

              <button
                type="button"
                onClick={() => setDarkTheme((d) => !d)}
                className={`w-full px-4 py-2.5 flex items-center gap-3 font-medium text-left ${tg.hover}`}
              >
                {darkTheme ? (
                  <Sun className="w-4 h-4 text-amber-300" />
                ) : (
                  <Moon className={`w-4 h-4 ${tg.muted}`} />
                )}
                <span>{darkTheme ? "Açık Tema" : "Koyu Tema"}</span>
              </button>

              <div className={`my-1.5 border-t ${tg.divider}`} />

              <button
                type="button"
                onClick={handleLogout}
                className={`w-full px-4 py-2.5 flex items-center gap-3 font-medium text-left text-rose-400 ${tg.hover}`}
              >
                <LogOut className="w-4 h-4" />
                <span>Çıkış</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {secretModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm ${tg.panel} rounded-2xl border ${tg.divider} shadow-2xl overflow-hidden`}
          >
            <div
              className={`px-4 py-3 ${tg.header} flex items-center justify-between`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <KeyRound className="w-4 h-4" />
                <span>Şifre Değiştir</span>
              </div>
              <button
                type="button"
                onClick={() => setSecretModalOpen(false)}
                className="p-1 rounded-full hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleVerifySecretPass} className="p-4 space-y-3">
              <p className={`text-xs ${tg.muted}`}>
                {storedSecretAuth && storedSecretAuth.passwordHash
                  ? "Devam etmek için şifreyi gir."
                  : "Yeni şifre belirle."}
              </p>

              <input
                type="password"
                autoFocus
                value={secretPassInput}
                onChange={(e) => {
                  setSecretPassInput(e.target.value);
                  if (secretError) setSecretError("");
                }}
                placeholder="Şifre (min 4 karakter)"
                className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none ${tg.input}`}
              />

              {(!storedSecretAuth || !storedSecretAuth.passwordHash) && (
                <input
                  type="password"
                  value={secretPassConfirm}
                  onChange={(e) => {
                    setSecretPassConfirm(e.target.value);
                    if (secretError) setSecretError("");
                  }}
                  placeholder="Şifreyi tekrar gir"
                  className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none ${tg.input}`}
                />
              )}

              {secretError && (
                <div className="text-xs font-medium text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2 text-center">
                  {secretError}
                </div>
              )}

              <button
                type="submit"
                className={`w-full py-2.5 rounded-lg text-sm font-semibold shadow ${tg.accent}`}
              >
                Onayla
              </button>
            </form>
          </div>
        </div>
      )}

      {isFdAdmin && showAdminModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md ${tg.panel} rounded-2xl border ${tg.divider} shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]`}
          >
            <div
              className={`px-4 py-3 ${tg.header} flex items-center justify-between`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <Shield className="w-4 h-4 text-amber-300" />
                <span>FD Yönetim</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                className="p-1 rounded-full hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`grid grid-cols-3 text-xs font-semibold border-b ${tg.divider}`}
            >
              <button
                type="button"
                onClick={() => setAdminTab("chats")}
                className={`py-2.5 border-b-2 transition ${
                  adminTab === "chats"
                    ? "border-[#2481cc] text-[#2481cc]"
                    : `border-transparent ${tg.muted}`
                }`}
              >
                Sohbetler ({dmMetaList.length})
              </button>
              <button
                type="button"
                onClick={() => setAdminTab("logins")}
                className={`py-2.5 border-b-2 transition ${
                  adminTab === "logins"
                    ? "border-[#2481cc] text-[#2481cc]"
                    : `border-transparent ${tg.muted}`
                }`}
              >
                Son 24s ({allLoginRecords.length})
              </button>
              <button
                type="button"
                onClick={() => setAdminTab("bans")}
                className={`py-2.5 border-b-2 transition ${
                  adminTab === "bans"
                    ? "border-[#2481cc] text-[#2481cc]"
                    : `border-transparent ${tg.muted}`
                }`}
              >
                Engelli ({Object.keys(bannedUsers).length})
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
                      Tümünü Temizle
                    </button>
                  )}
                  {dmMetaList.length === 0 ? (
                    <p className={`text-xs text-center py-8 ${tg.muted}`}>
                      Kayıt yok
                    </p>
                  ) : (
                    dmMetaList.map((item) => (
                      <div
                        key={item.threadKey}
                        className={`p-3 rounded-xl flex items-center justify-between gap-2 text-xs ${
                          darkTheme ? "bg-[#202b36]" : "bg-[#f1f3f5]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold truncate">
                            {formatThreadLabel(item.threadKey)}
                          </div>
                          <div className={`text-[11px] ${tg.muted}`}>
                            {item.count} • {formatRelativeTime(item.lastTs)}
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
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold shrink-0"
                        >
                          Sil
                        </button>
                      </div>
                    ))
                  )}
                </>
              )}

              {adminTab === "logins" &&
                (allLoginRecords.length === 0 ? (
                  <p className={`text-xs text-center py-8 ${tg.muted}`}>
                    Kayıt yok
                  </p>
                ) : (
                  allLoginRecords.map((entry) => {
                    const online = onlineMap.has(entry.key);
                    const banned = Boolean(bannedUsers && bannedUsers[entry.key]);
                    const latestTs = entry.times[0] || 0;
                    return (
                      <div
                        key={entry.key}
                        className={`p-3 rounded-xl flex items-start justify-between gap-2 text-xs ${
                          darkTheme ? "bg-[#202b36]" : "bg-[#f1f3f5]"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 ${
                              online ? "bg-emerald-500" : "bg-slate-400"
                            }`}
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="font-bold truncate">{entry.name}</div>
                            <div
                              className={`text-[11px] flex items-center gap-1 ${tg.muted}`}
                            >
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>
                                Girişler:{" "}
                                {entry.times.length > 0
                                  ? entry.times.map((t) => formatClock(t)).join(", ")
                                  : formatClock(latestTs)}
                              </span>
                            </div>
                          </div>
                        </div>
                        {!entry.isAdmin && !banned && (
                          <button
                            type="button"
                            onClick={() =>
                              handleBanUser({ id: entry.key, name: entry.name })
                            }
                            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold shrink-0"
                          >
                            Engelle
                          </button>
                        )}
                      </div>
                    );
                  })
                ))}

              {adminTab === "bans" &&
                (Object.keys(bannedUsers).length === 0 ? (
                  <p className={`text-xs text-center py-8 ${tg.muted}`}>
                    Kayıt yok
                  </p>
                ) : (
                  Object.values(bannedUsers).map((b) => (
                    <div
                      key={b.id}
                      className={`p-3 rounded-xl flex items-center justify-between gap-2 text-xs ${
                        darkTheme ? "bg-[#202b36]" : "bg-[#f1f3f5]"
                      }`}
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
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
