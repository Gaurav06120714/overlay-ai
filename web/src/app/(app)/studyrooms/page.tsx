"use client";

import { useEffect, useState, useRef, FormEvent } from "react";
import { 
  ApiRoom, 
  ApiRoomMember, 
  ApiRoomMessage, 
  listRooms, 
  createRoom, 
  joinRoom, 
  getRoom, 
  leaveRoom, 
  kickMember, 
  transferOwnership, 
  regenerateCode, 
  getMessages,
  getVoiceToken
} from "@/lib/roomApi";
import { getSocket, resolveSocketOrigin, fetchSocketToken } from "@/lib/roomSocket";
import { uploadToCloudinary, cloudinaryConfigured, isCloudinaryUrl } from "@/lib/cloudinary";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/ToastProvider";
import { Socket } from "socket.io-client";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import { LiveKitRoom, RoomAudioRenderer, TrackToggle, useParticipants } from '@livekit/components-react';
import { Track } from 'livekit-client';

// Common emoji for the picker (no extra dependency).
const EMOJIS = ['😀','😂','😊','😍','🤔','😎','😭','😅','🙌','👍','👎','🔥','🎉','💯','✅','❌','❤️','🚀','👀','🙏','💪','🤝','😱','🥳','😴','🤯','👏','⚡','💡','🧠','☕','🐛'];
// Quick one-tap reactions shown on each message.
const QUICK_REACT = ['👍','❤️','😂','🎉','🔥','👀','🙏','✅'];

function ActiveSpeakers() {
  const participants = useParticipants();
  const speaking = participants.filter(p => p.isSpeaking);
  if (speaking.length === 0) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 4, fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
      {speaking.map(p => p.name || p.identity).join(', ')}
    </div>
  );
}

export default function StudyRoomsPage() {
  const [rooms, setRooms] = useState<ApiRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<ApiRoom | null>(null);
  const [messages, setMessages] = useState<ApiRoomMessage[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(new Set());
  const [typingUsers, setTypingUsers] = useState<Map<string, NodeJS.Timeout>>(new Map());
  
  const [loading, setLoading] = useState(true);
  const [newMessage, setNewMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [reactOpenFor, setReactOpenFor] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleReact(messageId: string, emoji: string) {
    if (!activeRoom || !socket) return;
    socket.emit("studyroom:react", { roomId: activeRoom.id, messageId, emoji });
    setReactOpenFor(null);
  }
  const [socket, setSocket] = useState<Socket | null>(null);
  
  const [showMembers, setShowMembers] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  
  const [createData, setCreateData] = useState({ name: "", description: "", pinnedUrl: "" });
  const [joinCode, setJoinCode] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [voiceToken, setVoiceToken] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const [voiceConnecting, setVoiceConnecting] = useState(false);
  const { error: setToast } = useToast();
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  // The invite popup: shown right after creating a room, and from the Invite button.
  const [inviteRoom, setInviteRoom] = useState<ApiRoom | null>(null);
  const [copied, setCopied] = useState<"" | "code" | "message">("");
  async function copy(text: string, what: "code" | "message") {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(""), 1800); }
    catch { setToast("Couldn't copy. Select the code and copy it."); }
  }

  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const myUserId = useRef<string>("");

  useEffect(() => {
    // get my user id from local storage or context if possible, but we don't strictly need it unless rendering my own msg differently
    const stored = localStorage.getItem('cv_user');
    if (stored) {
      try { myUserId.current = JSON.parse(stored).id; } catch (e) {}
    }
    
    loadRooms();
    initSocket();
    return () => {
      if (socket) socket.disconnect();
    };
  }, []);

  async function loadRooms() {
    try {
      const { rooms } = await listRooms();
      setRooms(rooms);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function initSocket() {
    try {
      const token = await fetchSocketToken();
      if (!token) return;
      const origin = await resolveSocketOrigin();
      const s = getSocket(token, origin);
      
      s.on("studyroom:presence", (userIds: string[]) => {
        setOnlineUsers(new Set(userIds));
      });

      s.on("studyroom:message", (msg: ApiRoomMessage) => {
        setMessages(prev => [...prev, msg]);
        setTimeout(scrollToBottom, 100);
      });

      // Live reaction updates from anyone in the room.
      s.on("studyroom:reaction", ({ messageId, emoji, userId, action }: { messageId: string; emoji: string; userId: string; action: "add" | "remove" }) => {
        const mine = userId === myUserId.current;
        setMessages(prev => prev.map(m => {
          if (m.id !== messageId) return m;
          const reactions = [...(m.reactions || [])];
          const idx = reactions.findIndex(r => r.emoji === emoji);
          if (action === "add") {
            if (idx === -1) reactions.push({ emoji, count: 1, mine });
            else reactions[idx] = { ...reactions[idx], count: reactions[idx].count + 1, mine: reactions[idx].mine || mine };
          } else if (idx !== -1) {
            const count = reactions[idx].count - 1;
            if (count <= 0) reactions.splice(idx, 1);
            else reactions[idx] = { ...reactions[idx], count, mine: mine ? false : reactions[idx].mine };
          }
          return { ...m, reactions };
        }));
      });

      s.on("studyroom:typing", ({ userId }: { userId: string }) => {
        setTypingUsers(prev => {
          const m = new Map(prev);
          if (m.has(userId)) clearTimeout(m.get(userId)!);
          m.set(userId, setTimeout(() => {
            setTypingUsers(current => {
              const next = new Map(current);
              next.delete(userId);
              return next;
            });
          }, 3000));
          return m;
        });
      });

      setSocket(s);
    } catch (err) {
      console.error("Socket error", err);
    }
  }

  async function selectRoom(r: ApiRoom) {
    if (activeRoom?.id === r.id) return;
    
    if (activeRoom && socket) {
      socket.emit("studyroom:leave", activeRoom.id);
    }

    try {
      const fullRoom = await getRoom(r.id);
      setActiveRoom(fullRoom);
      
      const { messages: msgs, nextCursor: cur } = await getMessages(r.id);
      setMessages(msgs);
      setNextCursor(cur);
      
      if (socket) {
        socket.emit("studyroom:join", r.id, (res: any) => {
          if (res.online) setOnlineUsers(new Set(res.online));
        });
      }
      
      setTimeout(scrollToBottom, 100);
      
      // Update unread count locally
      setRooms(prev => prev.map(pr => pr.id === r.id ? { ...pr, unread: 0 } : pr));
    } catch (err) {
      console.error(err);
      setToast("Failed to load room");
    }
  }

  async function handleJoinVoice() {
    if (!activeRoom) return;
    setVoiceConnecting(true);
    try {
      const { token, url } = await getVoiceToken(activeRoom.id);
      setVoiceToken(token);
      setVoiceUrl(url);
    } catch (err: any) {
      setToast(err.message || "Failed to join voice");
    } finally {
      setVoiceConnecting(false);
    }
  }

  async function handleLoadOlder() {
    if (!activeRoom || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      // Remember scroll height before fetching
      const scrollEl = chatScrollRef.current;
      const prevHeight = scrollEl?.scrollHeight || 0;
      
      const { messages: older, nextCursor: cur } = await getMessages(activeRoom.id, nextCursor);
      setMessages(prev => [...older, ...prev]);
      setNextCursor(cur);
      
      // Maintain scroll position
      setTimeout(() => {
        if (scrollEl) {
          scrollEl.scrollTop = scrollEl.scrollHeight - prevHeight;
        }
      }, 0);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingOlder(false);
    }
  }

  function scrollToBottom() {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  // Share an image/video: upload to Cloudinary, then send it as a typed chat message.
  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file || !activeRoom || !socket) return;
    setUploading(true);
    try {
      const { url, kind } = await uploadToCloudinary(file);
      const optimistic: ApiRoomMessage = {
        id: "temp-" + Date.now(),
        content: url,
        type: kind,
        createdAt: new Date().toISOString(),
        sender: { id: myUserId.current || "me", handle: "You", displayName: null, avatarUrl: null },
      };
      setMessages(prev => [...prev, optimistic]);
      socket.emit("studyroom:chat", { roomId: activeRoom.id, content: url, type: kind }, (msg: ApiRoomMessage) => {
        setMessages(prev => prev.map(m => m.id === optimistic.id ? msg : m));
      });
      setTimeout(scrollToBottom, 50);
    } catch (err) {
      setToast((err as Error).message || "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!newMessage.trim() || !activeRoom || !socket) return;

    const content = newMessage;
    setNewMessage("");

    // Optimistic UI (won't have final ID, but good for instant feel)
    const optimisticMsg: ApiRoomMessage = {
      id: "temp-" + Date.now(),
      content,
      type: "text",
      createdAt: new Date().toISOString(),
      sender: {
        id: myUserId.current || "me",
        handle: "You",
        displayName: null,
        avatarUrl: null
      }
    };
    
    socket.emit("studyroom:chat", { roomId: activeRoom.id, content }, (msg: ApiRoomMessage) => {
      setMessages(prev => prev.map(m => m.id === optimisticMsg.id ? msg : m));
    });

    setMessages(prev => [...prev, optimisticMsg]);
    setTimeout(scrollToBottom, 50);
  }

  function handleTyping(val: string) {
    setNewMessage(val);
    if (!socket || !activeRoom) return;
    
    if (typingTimeoutRef.current) return;
    
    socket.emit("studyroom:typing", { roomId: activeRoom.id });
    
    typingTimeoutRef.current = setTimeout(() => {
      typingTimeoutRef.current = null;
    }, 3000);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await createRoom({ ...createData });
      setRooms(prev => [r, ...prev]);
      setShowCreate(false);
      setCreateData({ name: "", description: "", pinnedUrl: "" });
      selectRoom(r);
      setInviteRoom(r);
    } catch (err: any) {
      setToast(err.message || "Failed to create room");
    }
  }

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await joinRoom(joinCode);
      if (!rooms.find(x => x.id === r.id)) {
        setRooms(prev => [r, ...prev]);
      }
      setShowJoin(false);
      setJoinCode("");
      selectRoom(r);
    } catch (err: any) {
      setToast(err.message || "Failed to join room");
    }
  }
  
  function handleLeave() {
    if (!activeRoom) return;
    setShowLeaveConfirm(true);
  }

  async function doLeave() {
    setShowLeaveConfirm(false);
    if (!activeRoom) return;
    try {
      await leaveRoom(activeRoom.id);
      setRooms(prev => prev.filter(r => r.id !== activeRoom.id));
      setActiveRoom(null);
    } catch (err: any) {
      setToast(err.message || "Failed to leave");
    }
  }

  function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}>Loading rooms...</div>;

  return (
    <div className="study-rooms">
      {/* LEFT PANEL */}
      <div className={`room-list ${activeRoom ? "hidden" : ""}`}>
        <div className="room-list-header">
          <h2>Your rooms</h2>
          <div className="room-list-actions">
            <button title="Join with Code" onClick={() => setShowJoin(true)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
            </button>
            <button title="Create Room" onClick={() => setShowCreate(true)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
          </div>
        </div>
        <div className="rooms-scroll">
          {rooms.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--faint)', fontSize: 13 }}>
              You haven't joined any study rooms yet.<br/><br/>
              Create one or join with a 6-digit code!
            </div>
          ) : (
            rooms.map(r => (
              <div key={r.id} className={`room-card ${activeRoom?.id === r.id ? 'active' : ''}`} onClick={() => selectRoom(r)}>
                <div className="room-card-icon">
                  {r.name.charAt(0).toUpperCase()}
                </div>
                <div className="room-card-info">
                  <div className="room-card-title">{r.name}</div>
                  <div className="room-card-preview">{r.lastMessage?.content || "No messages yet"}</div>
                  <div className="room-card-meta">
                    <div className="room-card-stats">
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                      {r.memberCount}
                    </div>
                    {r.unread && r.unread > 0 ? (
                      <div className="unread-badge">{r.unread > 99 ? '99+' : r.unread}</div>
                    ) : null}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* RIGHT PANEL */}
      {activeRoom ? (
        <div className="room-view">
          <div className="room-header">
            <div className="room-header-title">
              <button className="mobile-back" onClick={() => setActiveRoom(null)}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
              </button>
              <h1>{activeRoom.name}</h1>
              {activeRoom.description && (
                <div className="room-header-desc">{activeRoom.description}</div>
              )}
            </div>
            <div className="room-header-actions">
              <div style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600, marginRight: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <div className="online-dot"></div> {onlineUsers.size} online
              </div>

              {!voiceToken ? (
                <button className="btn-outline" onClick={handleJoinVoice} disabled={voiceConnecting} style={{ color: 'var(--accent)', borderColor: 'rgba(43, 69, 212, 0.3)' }}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
                  {voiceConnecting ? "Joining..." : "Join Voice"}
                </button>
              ) : (
                <LiveKitRoom serverUrl={voiceUrl} token={voiceToken} connect={true} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <RoomAudioRenderer />
                  <ActiveSpeakers />
                  <TrackToggle source={Track.Source.Microphone} className="btn-outline" style={{ color: 'var(--accent)', borderColor: 'rgba(43, 69, 212, 0.3)' }} />
                  <button className="btn-outline" onClick={() => setVoiceToken("")} style={{ color: 'var(--rose)', borderColor: 'var(--rose)' }}>Leave</button>
                </LiveKitRoom>
              )}

              <button className="btn-outline" onClick={() => setInviteRoom(activeRoom)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
                Invite
              </button>
              <button className="btn-outline" onClick={() => setShowMembers(!showMembers)} aria-expanded={showMembers}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                Members
              </button>
            </div>
          </div>
          
          {activeRoom.pinnedUrl && (
            <div className="room-pinned">
              <svg className="pin-icon" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M16 3.522v4.887l3.82 4.148V14h-6.82v8l-1 2-1-2v-8H4.18v-1.443l3.82-4.148V3.522c0-.829.67-1.5 1.5-1.5h5c.83 0 1.5.671 1.5 1.5z"/></svg>
              Pinned: <a href={activeRoom.pinnedUrl} target="_blank" rel="noopener noreferrer">{activeRoom.pinnedTitle || activeRoom.pinnedUrl}</a>
            </div>
          )}

          <div className="chat-area" ref={chatScrollRef}>
            {nextCursor && (
              <div style={{ textAlign: 'center', marginBottom: 12 }}>
                <button 
                  onClick={handleLoadOlder} 
                  disabled={loadingOlder}
                  style={{ background: 'var(--border)', border: 'none', padding: '6px 16px', borderRadius: 16, fontSize: 12, cursor: 'pointer' }}
                >
                  {loadingOlder ? "Loading..." : "Load older messages"}
                </button>
              </div>
            )}
            
            {messages.length === 0 && !nextCursor && (
              <div style={{ textAlign: 'center', margin: 'auto', color: 'var(--faint)', fontSize: 14 }}>
                This is the beginning of the room.<br/>Say hi! 👋
              </div>
            )}

            {messages.map((m, i) => {
              if (m.type === 'system') {
                return (
                  <div key={m.id} className="chat-msg system">
                    <div className="chat-msg-content">{m.content}</div>
                  </div>
                );
              }

              // Group consecutive messages by same author
              const prev = messages[i - 1];
              const isConsecutive = prev && prev.type !== 'system' && prev.sender.id === m.sender.id && (new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 300000);
              
              return (
                <div key={m.id} className="chat-msg" style={isConsecutive ? { marginTop: -8 } : {}}>
                  {!isConsecutive ? (
                    m.sender.avatarUrl ? (
                      <img src={m.sender.avatarUrl} alt="" className="chat-msg-av" />
                    ) : (
                      <div className="chat-msg-av" style={{ display: 'grid', placeItems: 'center', background: 'var(--border-2)', color: 'var(--ink)', fontWeight: 'bold' }}>
                        {(m.sender.displayName || m.sender.handle).charAt(0).toUpperCase()}
                      </div>
                    )
                  ) : (
                    <div style={{ width: 40, flex: 'none' }} />
                  )}
                  <div className="chat-msg-content">
                    {!isConsecutive && (
                      <div className="chat-msg-header">
                        <span className="chat-msg-author">{m.sender.displayName || m.sender.handle}</span>
                        <span className="chat-msg-time">{formatTime(m.createdAt)}</span>
                      </div>
                    )}
                    <div className="chat-msg-body">
                      {m.type === 'image' && isCloudinaryUrl(m.content) ? (
                        <a href={m.content} target="_blank" rel="noopener noreferrer">
                          { }
                          <img src={m.content} alt="shared image" style={{ maxWidth: 320, maxHeight: 320, borderRadius: 10, display: 'block' }} />
                        </a>
                      ) : m.type === 'video' && isCloudinaryUrl(m.content) ? (
                        <video src={m.content} controls style={{ maxWidth: 360, maxHeight: 320, borderRadius: 10, display: 'block' }} />
                      ) : (
                        /* Sanitized markdown rendering */
                        <ReactMarkdown rehypePlugins={[rehypeSanitize]}>
                          {m.content.replace(/@([a-zA-Z0-9_-]+)/g, '`<span class="chat-mention">@$1</span>`').replace(/`<span/g, '<span').replace(/span>`/g, 'span>')}
                        </ReactMarkdown>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                      {(m.reactions || []).map(r => (
                        <button key={r.emoji} type="button" onClick={() => handleReact(m.id, r.emoji)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, padding: '1px 7px', borderRadius: 12, cursor: 'pointer',
                            border: '1px solid ' + (r.mine ? 'var(--accent, #2B45D4)' : 'var(--border-2)'),
                            background: r.mine ? 'rgba(43,69,212,.12)' : 'var(--paper)', color: 'var(--ink)' }}>
                          {r.emoji} {r.count}
                        </button>
                      ))}
                      <div style={{ position: 'relative' }}>
                        <button type="button" title="React" onClick={() => setReactOpenFor(reactOpenFor === m.id ? null : m.id)}
                          style={{ fontSize: 12, opacity: .55, background: 'none', border: 'none', cursor: 'pointer', padding: '1px 4px' }}>😊＋</button>
                        {reactOpenFor === m.id && (
                          <div style={{ position: 'absolute', bottom: '120%', left: 0, display: 'flex', gap: 2, background: 'var(--card, #fff)', border: '1px solid var(--border-2)', borderRadius: 10, padding: 4, boxShadow: '0 6px 20px rgba(0,0,0,.15)', zIndex: 20 }}>
                            {QUICK_REACT.map(e => (
                              <button key={e} type="button" onClick={() => handleReact(m.id, e)} style={{ fontSize: 18, background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}>{e}</button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          <div className="chat-input-area">
            <form className="chat-input-wrap" onSubmit={handleSend}>
              <textarea 
                className="chat-input"
                placeholder={`Message ${activeRoom.name}...`}
                value={newMessage}
                onChange={e => handleTyping(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend(e);
                  }
                }}
              />
              <div className="chat-actions">
                <div className="chat-typing">
                  {uploading ? (
                    <span className="typing-dots">Uploading…</span>
                  ) : typingUsers.size > 0 ? (
                    <span className="typing-dots">Someone is typing</span>
                  ) : null}
                </div>
                <div style={{ position: "relative" }}>
                  <button
                    type="button"
                    className="send-btn"
                    title="Emoji"
                    onClick={() => setShowEmoji(v => !v)}
                    style={{ background: "var(--paper)", color: "var(--ink)", border: "1px solid var(--border-2)" }}
                  >
                    😊
                  </button>
                  {showEmoji && (
                    <div style={{ position: "absolute", bottom: "110%", right: 0, background: "var(--card, #fff)", border: "1px solid var(--border-2)", borderRadius: 12, padding: 8, display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 2, boxShadow: "0 8px 30px rgba(0,0,0,.15)", zIndex: 20, width: 260 }}>
                      {EMOJIS.map(e => (
                        <button key={e} type="button" onClick={() => { setNewMessage(m => m + e); setShowEmoji(false); }}
                          style={{ fontSize: 20, background: "none", border: "none", cursor: "pointer", padding: 4, borderRadius: 6 }}>
                          {e}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {cloudinaryConfigured() && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,video/*"
                      style={{ display: "none" }}
                      onChange={handleUpload}
                    />
                    <button
                      type="button"
                      className="send-btn"
                      title="Share an image or video"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      style={{ background: "var(--paper)", color: "var(--ink)", border: "1px solid var(--border-2)" }}
                    >
                      📎
                    </button>
                  </>
                )}
                <button type="submit" className="send-btn" disabled={!newMessage.trim()}>
                  Send
                </button>
              </div>
            </form>
          </div>
          
          {/* MEMBERS SIDEBAR */}
          <div className={`members-panel ${showMembers ? 'open' : ''}`}>
            <div className="members-header">
              Members — {activeRoom.members?.length || 0}
            </div>
            <div className="members-list">
              <button type="button" onClick={() => setInviteRoom(activeRoom)} title="Show and copy the invite code"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px', fontSize: 12, color: 'var(--muted)', fontWeight: 600, background: 'none', border: '1px dashed var(--border-2)', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 6 }}>
                <span>Invite code: <strong style={{ color: 'var(--ink)', letterSpacing: 1 }}>{activeRoom.joinCode}</strong></span>
                <span style={{ color: 'var(--accent)' }}>Copy</span>
              </button>
              
              {activeRoom.members?.map(m => (
                <div key={m.id} className="member-item">
                  <div className="member-av-wrap">
                    {m.user.avatarUrl ? (
                      <img src={m.user.avatarUrl} alt="" className="member-av" />
                    ) : (
                      <div className="member-av" style={{ display: 'grid', placeItems: 'center', fontWeight: 'bold' }}>
                        {(m.user.displayName || m.user.handle).charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className={`member-status ${onlineUsers.has(m.user.id) ? '' : 'offline'}`} />
                  </div>
                  <div className="member-info">
                    <div className="member-name">{m.user.displayName || m.user.handle}</div>
                    <div className={`member-role ${m.role === 'owner' ? 'owner-badge' : ''}`}>{m.role}</div>
                  </div>
                </div>
              ))}
              
              <div style={{ marginTop: 'auto', padding: 8 }}>
                <button onClick={handleLeave} style={{ width: '100%', background: 'transparent', border: '1px solid var(--border-2)', color: 'var(--rose)', padding: '8px', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}>
                  Leave Room
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="room-view" style={{ display: 'grid', placeItems: 'center' }}>
          <div style={{ textAlign: 'center', color: 'var(--faint)' }}>
            <svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="currentColor" strokeWidth="1" style={{ margin: '0 auto 16px', opacity: 0.5 }}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            <h2>Select a room</h2>
            <p style={{ marginTop: 8, fontSize: 14 }}>Or create a new one to start discussing.</p>
          </div>
        </div>
      )}

      {/* CREATE MODAL */}
      {showCreate && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'grid', placeItems: 'center', padding: 20 }}>
          <form style={{ background: 'var(--card)', padding: 24, borderRadius: 16, width: '100%', maxWidth: 400, boxShadow: '0 10px 40px rgba(0,0,0,0.2)' }} onSubmit={handleCreate}>
            <h2 style={{ marginBottom: 16, fontSize: 20 }}>Create Study Room</h2>
            <div style={{ marginBottom: 12 }}>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 13, fontWeight: 600 }}>Room Name</label>
              <input required style={{ width: '100%', padding: '10px 12px', background: 'var(--bg)', border: '1px solid var(--border-2)', borderRadius: 8, color: 'var(--ink)' }} value={createData.name} onChange={e => setCreateData({...createData, name: e.target.value})} placeholder="e.g. DP Practice" />
            </div>
            <div style={{ marginBottom: 12 }}>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 13, fontWeight: 600 }}>Description (Optional)</label>
              <input style={{ width: '100%', padding: '10px 12px', background: 'var(--bg)', border: '1px solid var(--border-2)', borderRadius: 8, color: 'var(--ink)' }} value={createData.description} onChange={e => setCreateData({...createData, description: e.target.value})} placeholder="What's this room about?" />
            </div>
            <div style={{ marginBottom: 24 }}>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 13, fontWeight: 600 }}>Pinned Problem URL (Optional)</label>
              <input type="url" style={{ width: '100%', padding: '10px 12px', background: 'var(--bg)', border: '1px solid var(--border-2)', borderRadius: 8, color: 'var(--ink)' }} value={createData.pinnedUrl} onChange={e => setCreateData({...createData, pinnedUrl: e.target.value})} placeholder="https://leetcode.com/problems/..." />
            </div>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setShowCreate(false)} style={{ padding: '10px 16px', background: 'transparent', border: '1px solid var(--border-2)', borderRadius: 8, cursor: 'pointer', color: 'var(--ink)', fontWeight: 600 }}>Cancel</button>
              <button type="submit" style={{ padding: '10px 16px', background: 'var(--accent)', border: 'none', borderRadius: 8, cursor: 'pointer', color: '#fff', fontWeight: 600 }}>Create Room</button>
            </div>
          </form>
        </div>
      )}

      {/* JOIN MODAL */}
      {showJoin && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'grid', placeItems: 'center', padding: 20 }}>
          <form style={{ background: 'var(--card)', padding: 24, borderRadius: 16, width: '100%', maxWidth: 320, boxShadow: '0 10px 40px rgba(0,0,0,0.2)' }} onSubmit={handleJoin}>
            <h2 style={{ marginBottom: 16, fontSize: 20 }}>Join Room</h2>
            <div style={{ marginBottom: 24 }}>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 13, fontWeight: 600 }}>6-Digit Join Code</label>
              <input required maxLength={6} style={{ width: '100%', padding: '10px 12px', background: 'var(--bg)', border: '1px solid var(--border-2)', borderRadius: 8, color: 'var(--ink)', fontSize: 20, textAlign: 'center', letterSpacing: 4 }} value={joinCode} onChange={e => setJoinCode(e.target.value)} placeholder="123456" />
            </div>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setShowJoin(false)} style={{ padding: '10px 16px', background: 'transparent', border: '1px solid var(--border-2)', borderRadius: 8, cursor: 'pointer', color: 'var(--ink)', fontWeight: 600 }}>Cancel</button>
              <button type="submit" style={{ padding: '10px 16px', background: 'var(--accent)', border: 'none', borderRadius: 8, cursor: 'pointer', color: '#fff', fontWeight: 600 }}>Join Room</button>
            </div>
          </form>
        </div>
      )}

      {/* INVITE MODAL */}
      {inviteRoom && (
        <div onClick={() => setInviteRoom(null)} onKeyDown={e => { if (e.key === "Escape") setInviteRoom(null); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'grid', placeItems: 'center', padding: 20 }}>
          <div role="dialog" aria-modal="true" aria-labelledby="invite-title" onClick={e => e.stopPropagation()}
            style={{ background: 'var(--card)', padding: 24, borderRadius: 16, width: '100%', maxWidth: 380, boxShadow: '0 10px 40px rgba(0,0,0,0.2)', textAlign: 'center' }}>
            <h2 id="invite-title" style={{ fontSize: 20, marginBottom: 4 }}>Invite people to {inviteRoom.name}</h2>
            <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 18 }}>They open Study Rooms, choose Join and enter this code.</p>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 34, fontWeight: 800, letterSpacing: 8, padding: '14px 0', border: '1px dashed var(--border-2)', borderRadius: 12, background: 'var(--paper)', userSelect: 'all' }}>
              {inviteRoom.joinCode}
            </div>
            <div style={{ display: 'grid', gap: 10, marginTop: 18 }}>
              <button type="button" autoFocus onClick={() => copy(inviteRoom.joinCode, "code")}
                style={{ padding: '12px 16px', background: 'var(--accent)', border: 'none', borderRadius: 10, cursor: 'pointer', color: '#fff', fontWeight: 700, fontSize: 15, fontFamily: 'inherit' }}>
                {copied === "code" ? "Copied ✓" : "Copy code"}
              </button>
              <button type="button" onClick={() => copy(`Join my study room "${inviteRoom.name}" on Overlay: open https://overlayai.dev/studyrooms, choose Join and enter ${inviteRoom.joinCode}`, "message")}
                style={{ padding: '11px 16px', background: 'transparent', border: '1px solid var(--border-2)', borderRadius: 10, cursor: 'pointer', color: 'var(--ink)', fontWeight: 600, fontSize: 14, fontFamily: 'inherit' }}>
                {copied === "message" ? "Copied ✓" : "Copy invite message"}
              </button>
              <button type="button" onClick={() => setInviteRoom(null)}
                style={{ padding: '8px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', fontWeight: 600, fontSize: 14, fontFamily: 'inherit' }}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={showLeaveConfirm}
        title="Leave room"
        message="Are you sure you want to leave this room?"
        confirmLabel="Leave"
        cancelLabel="Cancel"
        danger
        onConfirm={doLeave}
        onCancel={() => setShowLeaveConfirm(false)}
      />
    </div>
  );
}
