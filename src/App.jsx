import React, { useState, useEffect, useRef, useMemo } from "react";
import { initializeApp, getApps } from "firebase/app";
import {
  getDatabase,
  ref,
  set,
  push,
  onValue,
  remove,
} from "firebase/database";
import {
  Send,
  LogOut,
  Shield,
  Lock,
  Share2,
  Check,
  CheckCheck,
  Trash2,
  X,
  Search,
  ArrowLeft,
  Menu,
  MessageSquare,
  KeyRound,
  Plus,
  FileText,
} from "lucide-react";

const FIREBASE_CONFIG =
  typeof window !== "undefined" && window.__FIREBASE_CONFIG__
    ? window.__FIREBASE_CONFIG__
    : null;

const STORAGE_PREFIX = "kanka_tg_";
const DB_ROOT = "kanka";
const ONE_HOUR_MS = 60 * 60 * 1000;

const DARK_THEME = {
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
  const s = String(str || "n");
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += s.charCodeAt(i);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

function getInitials(name) {
  const clean = String(name || "N").trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function normalizeNick(name) {
  return String(name || "")
    .trim()
    .toLocaleLowerCase("tr");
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
  const [activeSessionNick, setActiveSessionNick] = useState("");
  const [passwordInput, setPasswordInput] = useState("");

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

  const [isFdAuthenticated, setIsFdAuthenticated] = useState(false);
  const [entered, setEntered] = useState(false);

  const [myId] = useState(() => {
    if (typeof window === "undefined") return "knk_guest";
    const existing = window.localStorage.getItem(`${STORAGE_PREFIX}uid`);
    if (existing) return existing;
    const created = "knk_" + Math.random().toString(36).slice(2, 9);
    window.localStorage.setItem(`${STORAGE_PREFIX}uid`, created);
    return created;
  });

  const [toast, setToast] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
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
  const [secretUnlocked, setSecretUnlocked] = useState(false);
  const [secretMessages, setSecretMessages] = useState([]);
  const [secretExpiredCount, setSecretExpiredCount] = useState(0);
  const [secretInput, setSecretInput] = useState("");

  const [notes, setNotes] = useState(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}notes_v1`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [activeNoteId, setActiveNoteId] = useState(null);
  const [noteMessagesMap, setNoteMessagesMap] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}note_msgs_v1`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [noteExpiredCount, setNoteExpiredCount] = useState(0);
  const [noteInput, setNoteInput] = useState("");

  const [newNoteModalOpen, setNewNoteModalOpen] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState("");

  const dbRef = useRef(null);
  const noteBottomRef = useRef(null);
  const secretBottomRef = useRef(null);
  const purgeInFlightRef = useRef(new Set());

  const tg = DARK_THEME;
  const effectiveNick = entered ? activeSessionNick : nickname;
  const isFdAdmin =
    entered && isReservedFdName(effectiveNick) && isFdAuthenticated;
  const myDisplayNick = isFdAdmin ? "FD" : effectiveNick.trim() || "Kullanıcı";
  const ownerKey = isFdAdmin
    ? "fd"
    : normalizeNick(activeSessionNick) || myId;

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) || null,
    [notes, activeNoteId]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase("tr");
    const list = notes.filter((n) =>
      q ? (n.title || "").toLocaleLowerCase("tr").includes(q) : true
    );
    return list.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  }, [notes, searchQuery]);

  const activeNoteMessages = useMemo(() => {
    if (!activeNoteId) return [];
    const raw = noteMessagesMap[activeNoteId] || [];
    return raw
      .filter((m) => !m?.ts || nowTick - Number(m.ts) < ONE_HOUR_MS)
      .sort((a, b) => (a.ts || 0) - (b.ts || 0))
      .slice(-150);
  }, [activeNoteId, noteMessagesMap, nowTick]);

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
    window.localStorage.removeItem(`${STORAGE_PREFIX}nickname`);
    window.localStorage.setItem(`${STORAGE_PREFIX}entered`, "0");
    window.localStorage.setItem(`${STORAGE_PREFIX}fd_authed`, "0");
    window.localStorage.setItem(`${STORAGE_PREFIX}dark_theme`, "1");
    window.localStorage.setItem(
      `${STORAGE_PREFIX}auto_clear_dm`,
      autoClearOnClose ? "1" : "0"
    );
  }, [autoClearOnClose]);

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
      `${STORAGE_PREFIX}notes_v1`,
      JSON.stringify(notes)
    );
  }, [notes]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      `${STORAGE_PREFIX}note_msgs_v1`,
      JSON.stringify(noteMessagesMap)
    );
  }, [noteMessagesMap]);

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

    return () => {
      unsubFdAuth();
      unsubSecretAuth();
    };
  }, []);

  useEffect(() => {
    if (!entered || !dbRef.current || !ownerKey) return;

    const notesRef = ref(dbRef.current, `${DB_ROOT}/notes/${ownerKey}`);
    const unsubNotes = onValue(notesRef, (snap) => {
      const val = snap.val() || {};
      const list = Object.entries(val)
        .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
        .filter((n) => n && n.title);
      if (list.length > 0) {
        setNotes(list);
      }
    });

    return () => unsubNotes();
  }, [entered, ownerKey]);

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

  useEffect(() => {
    if (!entered || !activeNoteId || !dbRef.current || !ownerKey) {
      setNoteExpiredCount(0);
      return;
    }

    const msgsPath = `${DB_ROOT}/note_messages/${ownerKey}/${activeNoteId}`;
    const noticePath = `${DB_ROOT}/note_expired_notices/${ownerKey}/${activeNoteId}`;

    const unsubMsgs = onValue(ref(dbRef.current, msgsPath), (snap) => {
      const val = snap.val() || {};
      const entries = Object.entries(val)
        .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
        .sort((a, b) => (a.ts || 0) - (b.ts || 0));

      purgeExpiredMessagesAtPath(msgsPath, noticePath, entries, Date.now());

      const active = entries.filter(
        (m) => !m?.ts || Date.now() - Number(m.ts) < ONE_HOUR_MS
      );
      setNoteMessagesMap((prev) => ({ ...prev, [activeNoteId]: active }));
    });

    const unsubNotices = onValue(ref(dbRef.current, noticePath), (snap) => {
      const val = snap.val() || {};
      const total = Object.values(val).reduce(
        (acc, item) => acc + (Number(item?.count) || 1),
        0
      );
      setNoteExpiredCount(total);
    });

    return () => {
      unsubMsgs();
      unsubNotices();
    };
  }, [entered, activeNoteId, ownerKey, nowTick]);

  useEffect(() => {
    if (activeNoteId && noteBottomRef.current) {
      noteBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeNoteMessages, activeNoteId]);

  function resetToCleanLogin() {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(`${STORAGE_PREFIX}nickname`);
      window.localStorage.setItem(`${STORAGE_PREFIX}entered`, "0");
      window.localStorage.setItem(`${STORAGE_PREFIX}fd_authed`, "0");
    }
    setActiveSessionNick("");
    setNickname("");
    setPasswordInput("");
    setIsFdAuthenticated(false);
    setSecretModalOpen(false);
    setSecretPassInput("");
    setSecretPassConfirm("");
    setNewNoteModalOpen(false);
    setNewNoteTitle("");
    setActiveNoteId(null);
    setSecretUnlocked(false);
    setDrawerOpen(false);
    setEntered(false);
  }

  function handleEnter(e) {
    if (e) e.preventDefault();
    const cleanNick = nickname.trim();
    const pass = passwordInput.trim();

    if (!cleanNick || pass.length < 4) {
      resetToCleanLogin();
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
        setEntered(true);
        return;
      }
      if (incomingHash !== storedFdAuth.passwordHash) {
        resetToCleanLogin();
        return;
      }
      setPasswordInput("");
      setActiveSessionNick("FD");
      setNickname("");
      setIsFdAuthenticated(true);
      setEntered(true);
      return;
    }

    const userKey = normalizeNick(cleanNick);
    const incomingUserHash = hashSecret(pass);
    const existingHash = userPasswords[userKey];

    if (existingHash && existingHash !== incomingUserHash) {
      resetToCleanLogin();
      return;
    }

    if (!existingHash) {
      setUserPasswords((prev) => ({ ...prev, [userKey]: incomingUserHash }));
    }

    setPasswordInput("");
    setIsFdAuthenticated(false);
    setActiveSessionNick(cleanNick);
    setNickname("");
    setEntered(true);
  }

  function handleLogout() {
    resetToCleanLogin();
  }

  function handleCopyInvite() {
    const shareUrl =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "";
    const text = shareUrl
      ? `Not Defterim: ${shareUrl}`
      : "Not Defterim";
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedInvite(true);
    setToast("Bağlantı kopyalandı.");
    setTimeout(() => setCopiedInvite(false), 2000);
  }

  function handleCreateNote(e) {
    if (e) e.preventDefault();
    const title = newNoteTitle.trim();
    if (!title) return;
    const now = Date.now();
    const note = {
      id: "note_" + now + "_" + Math.random().toString(36).slice(2, 6),
      title,
      createdAt: now,
      updatedAt: now,
    };
    setNotes((prev) => [note, ...prev]);
    if (dbRef.current && ownerKey) {
      set(ref(dbRef.current, `${DB_ROOT}/notes/${ownerKey}/${note.id}`), note);
    }
    setNewNoteTitle("");
    setNewNoteModalOpen(false);
    setSecretUnlocked(false);
    setActiveNoteId(note.id);
    setToast("Not oluşturuldu.");
  }

  function handleDeleteNote(noteId) {
    if (!noteId) return;
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    setNoteMessagesMap((prev) => {
      const next = { ...prev };
      delete next[noteId];
      return next;
    });
    if (activeNoteId === noteId) {
      setActiveNoteId(null);
    }
    if (dbRef.current && ownerKey) {
      remove(ref(dbRef.current, `${DB_ROOT}/notes/${ownerKey}/${noteId}`));
      remove(ref(dbRef.current, `${DB_ROOT}/note_messages/${ownerKey}/${noteId}`));
      remove(
        ref(dbRef.current, `${DB_ROOT}/note_expired_notices/${ownerKey}/${noteId}`)
      );
    }
    setToast("Not silindi.");
  }

  function handleCloseNote() {
    if (activeNoteId && autoClearOnClose) {
      setNoteMessagesMap((prev) => {
        const next = { ...prev };
        delete next[activeNoteId];
        return next;
      });
      if (dbRef.current && ownerKey) {
        remove(
          ref(dbRef.current, `${DB_ROOT}/note_messages/${ownerKey}/${activeNoteId}`)
        );
        remove(
          ref(
            dbRef.current,
            `${DB_ROOT}/note_expired_notices/${ownerKey}/${activeNoteId}`
          )
        );
      }
      setToast("Not kapatılırken temizlendi.");
    }
    setActiveNoteId(null);
  }

  function handleSendNoteMsg(e) {
    e.preventDefault();
    if (!activeNoteId || !noteInput.trim()) return;
    const clean = noteInput.trim();
    setNoteInput("");
    const now = Date.now();
    const msg = {
      id: "nm_" + now + "_" + Math.random().toString(36).slice(2, 5),
      senderId: myId,
      senderName: myDisplayNick,
      text: clean,
      ts: now,
    };

    setNoteMessagesMap((prev) => ({
      ...prev,
      [activeNoteId]: [...(prev[activeNoteId] || []).slice(-149), msg],
    }));
    setNotes((prev) =>
      prev.map((n) =>
        n.id === activeNoteId
          ? { ...n, updatedAt: now, lastPreview: clean }
          : n
      )
    );

    if (dbRef.current && ownerKey) {
      push(
        ref(dbRef.current, `${DB_ROOT}/note_messages/${ownerKey}/${activeNoteId}`),
        msg
      );
      set(
        ref(dbRef.current, `${DB_ROOT}/notes/${ownerKey}/${activeNoteId}/updatedAt`),
        now
      );
      set(
        ref(
          dbRef.current,
          `${DB_ROOT}/notes/${ownerKey}/${activeNoteId}/lastPreview`
        ),
        clean
      );
    }
  }

  function handleDeleteNoteMsg(msg) {
    if (!activeNoteId || !msg) return;
    const key = msg.fbKey || msg.id;
    setNoteMessagesMap((prev) => ({
      ...prev,
      [activeNoteId]: (prev[activeNoteId] || []).filter(
        (item) => (item.fbKey || item.id) !== key
      ),
    }));
    if (dbRef.current && ownerKey && msg.fbKey) {
      remove(
        ref(
          dbRef.current,
          `${DB_ROOT}/note_messages/${ownerKey}/${activeNoteId}/${msg.fbKey}`
        )
      );
    }
    setToast("Mesaj silindi.");
  }

  function handleClearActiveNoteMsgs() {
    if (!activeNoteId) return;
    setNoteMessagesMap((prev) => {
      const next = { ...prev };
      delete next[activeNoteId];
      return next;
    });
    if (dbRef.current && ownerKey) {
      remove(
        ref(dbRef.current, `${DB_ROOT}/note_messages/${ownerKey}/${activeNoteId}`)
      );
      remove(
        ref(
          dbRef.current,
          `${DB_ROOT}/note_expired_notices/${ownerKey}/${activeNoteId}`
        )
      );
    }
    setNoteExpiredCount(0);
    setToast("Temizlendi.");
  }

  function handleOpenSecretMenu() {
    setDrawerOpen(false);
    setSecretPassInput("");
    setSecretPassConfirm("");
    if (secretUnlocked) {
      setActiveNoteId(null);
      return;
    }
    setSecretModalOpen(true);
  }

  function handleVerifySecretPass(e) {
    if (e) e.preventDefault();
    const pass = secretPassInput.trim();
    if (pass.length < 4) {
      resetToCleanLogin();
      return;
    }
    const incomingHash = hashSecret(pass);

    if (!storedSecretAuth || !storedSecretAuth.passwordHash) {
      if (secretPassConfirm.trim() !== pass) {
        resetToCleanLogin();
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
      setActiveNoteId(null);
      setSecretUnlocked(true);
      setSecretModalOpen(false);
      setSecretPassInput("");
      setSecretPassConfirm("");
      setToast("Şifre güncellendi.");
      return;
    }

    if (incomingHash !== storedSecretAuth.passwordHash) {
      resetToCleanLogin();
      return;
    }

    setActiveNoteId(null);
    setSecretUnlocked(true);
    setSecretModalOpen(false);
    setSecretPassInput("");
    setSecretPassConfirm("");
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

  const hasRightPaneActive = Boolean(activeNote || secretUnlocked);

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
        </header>

        <main className="w-full max-w-sm mx-auto my-auto">
          <div
            className={`${tg.panel} rounded-2xl shadow-xl border ${tg.divider} p-5 space-y-4`}
          >
            <div className="flex items-center gap-3 pb-2.5 border-b border-white/10">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#1e3a5f] text-sky-300">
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
                  onChange={(e) => setNickname(e.target.value)}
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
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#2563eb] transition ${tg.input}`}
                />
              </div>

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

      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <aside
          className={`${
            hasRightPaneActive ? "hidden md:flex" : "flex"
          } flex-col w-full md:w-[340px] lg:w-[380px] shrink-0 ${tg.panel} border-r ${tg.divider}`}
        >
          <header
            className={`h-12 px-2.5 flex items-center justify-between gap-2 shrink-0 ${tg.header}`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="p-1.5 rounded-full hover:bg-white/10 transition shrink-0"
                title="Menü"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-bold text-base tracking-tight truncate">
                Notlarım
              </span>
              {isFdAdmin && (
                <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black shrink-0">
                  FD
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setNewNoteTitle("");
                  setNewNoteModalOpen(true);
                }}
                className="px-2.5 py-1 rounded-full bg-[#2481cc] hover:bg-[#1e70b3] text-white text-xs font-semibold inline-flex items-center gap-1 transition"
                title="Yeni Not Oluştur"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Yeni Not Oluştur</span>
              </button>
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
                placeholder="Notlarda ara..."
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
            {filteredNotes.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full px-6 text-center space-y-3">
                <div className="w-14 h-14 rounded-full flex items-center justify-center bg-[#202b36]">
                  <FileText className={`w-7 h-7 ${tg.accentText}`} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewNoteTitle("");
                    setNewNoteModalOpen(true);
                  }}
                  className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 shadow ${tg.accent}`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Yeni Not Oluştur</span>
                </button>
              </div>
            ) : (
              filteredNotes.map((note) => {
                const isSelected = activeNoteId === note.id;
                const msgs = noteMessagesMap[note.id] || [];
                const lastMsg = msgs[msgs.length - 1];
                const preview =
                  lastMsg?.text || note.lastPreview || "Henüz mesaj yok";

                return (
                  <div
                    key={note.id}
                    className={`w-full px-3 py-2.5 flex items-center gap-2.5 transition border-b ${tg.divider} ${
                      isSelected ? tg.activeRow : tg.hover
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSecretUnlocked(false);
                        setActiveNoteId(note.id);
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <div
                        className={`w-11 h-11 rounded-full ${getAvatarColor(
                          note.title
                        )} flex items-center justify-center text-white font-bold text-xs shadow-sm shrink-0`}
                      >
                        {getInitials(note.title)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm truncate">
                            {note.title}
                          </span>
                          <span
                            className={`text-[11px] shrink-0 ${
                              isSelected ? "text-white/80" : tg.muted
                            }`}
                          >
                            {formatClock(lastMsg?.ts || note.updatedAt)}
                          </span>
                        </div>

                        <p
                          className={`text-xs truncate mt-0.5 ${
                            isSelected ? "text-white/80" : tg.muted
                          }`}
                        >
                          {preview}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteNote(note.id)}
                      className="p-1.5 rounded-full hover:bg-white/10 text-[#9fb1c4] hover:text-rose-400 shrink-0 transition"
                      title="Notu Sil"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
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
                    <div className="px-3 py-1 rounded-xl text-[11px] italic bg-[#182533] text-[#9fb1c4]">
                      {secretExpiredCount} mesaj zaman aşımı nedeniyle silindi
                    </div>
                  </div>
                )}

                {secretMessages.length === 0 ? (
                  <div className="h-full flex items-center justify-center">
                    <div className="px-3.5 py-1.5 rounded-2xl text-xs shadow-sm bg-[#182533] text-[#7f91a4]">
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
                          } hover:bg-white/10 text-[#9fb1c4]`}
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
                              mine ? "text-white/75" : "text-[#b6cce0]"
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
          ) : activeNote ? (
            <>
              <header
                className={`h-12 px-2.5 flex items-center justify-between gap-2 shrink-0 ${tg.header} shadow-sm`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={handleCloseNote}
                    className="p-1.5 rounded-full hover:bg-white/10 transition md:hidden"
                    title="Geri"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div
                    className={`w-8 h-8 rounded-full ${getAvatarColor(
                      activeNote.title
                    )} flex items-center justify-center text-white font-bold text-xs shrink-0`}
                  >
                    {getInitials(activeNote.title)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate leading-tight">
                      {activeNote.title}
                    </div>
                    <div className="text-[10px] text-white/75 truncate leading-tight">
                      {autoClearOnClose ? "kapatınca sil" : "not defteri"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearActiveNoteMsgs}
                    className="p-1.5 rounded-full hover:bg-white/10 transition"
                    title="Tümünü Sil"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseNote}
                    className="p-1.5 rounded-full hover:bg-white/10 transition hidden md:block"
                    title="Kapat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </header>

              <div className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-5 py-2.5 space-y-2">
                {noteExpiredCount > 0 && (
                  <div className="flex justify-center">
                    <div className="px-3 py-1 rounded-xl text-[11px] italic bg-[#182533] text-[#9fb1c4]">
                      {noteExpiredCount} mesaj zaman aşımı nedeniyle silindi
                    </div>
                  </div>
                )}

                {activeNoteMessages.length === 0 ? (
                  <div className="h-full flex items-center justify-center">
                    <div className="px-3.5 py-1.5 rounded-2xl text-xs shadow-sm bg-[#182533] text-[#7f91a4]">
                      Mesaj yok
                    </div>
                  </div>
                ) : (
                  activeNoteMessages.map((m) => {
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
                          onClick={() => handleDeleteNoteMsg(m)}
                          className={`p-1 rounded-full transition opacity-70 hover:opacity-100 ${
                            mine ? "order-1" : "order-2"
                          } hover:bg-white/10 text-[#9fb1c4]`}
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
                              mine ? "text-white/75" : "text-[#b6cce0]"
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
                <div ref={noteBottomRef} />
              </div>

              <form
                onSubmit={handleSendNoteMsg}
                className={`p-2 sm:px-3.5 flex items-center gap-2 shrink-0 border-t ${tg.divider} ${tg.panel}`}
              >
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Mesaj yaz..."
                  className={`flex-1 px-3.5 py-2 rounded-full text-sm outline-none ${tg.input}`}
                />
                <button
                  type="submit"
                  disabled={!noteInput.trim()}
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
                <div className="text-xs text-white/75">{notes.length} not</div>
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

      {newNoteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm ${tg.panel} rounded-2xl border ${tg.divider} shadow-2xl overflow-hidden`}
          >
            <div
              className={`px-4 py-3 ${tg.header} flex items-center justify-between`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <Plus className="w-4 h-4" />
                <span>Yeni Not Oluştur</span>
              </div>
              <button
                type="button"
                onClick={() => setNewNoteModalOpen(false)}
                className="p-1 rounded-full hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateNote} className="p-4 space-y-3">
              <input
                type="text"
                autoFocus
                maxLength={60}
                value={newNoteTitle}
                onChange={(e) => setNewNoteTitle(e.target.value)}
                placeholder="Not başlığı"
                className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none ${tg.input}`}
              />
              <button
                type="submit"
                disabled={!newNoteTitle.trim()}
                className={`w-full py-2.5 rounded-lg text-sm font-semibold disabled:opacity-40 shadow ${tg.accent}`}
              >
                Oluştur
              </button>
            </form>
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
                onChange={(e) => setSecretPassInput(e.target.value)}
                placeholder="Şifre (min 4 karakter)"
                className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none ${tg.input}`}
              />

              {(!storedSecretAuth || !storedSecretAuth.passwordHash) && (
                <input
                  type="password"
                  value={secretPassConfirm}
                  onChange={(e) => setSecretPassConfirm(e.target.value)}
                  placeholder="Şifreyi tekrar gir"
                  className={`w-full px-3.5 py-2 rounded-lg text-sm outline-none ${tg.input}`}
                />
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
    </div>
  );
}
