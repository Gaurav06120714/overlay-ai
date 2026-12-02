import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export interface ApiRoomMember {
  id: string;
  role: string;
  joinedAt: string;
  user: {
    id: string;
    handle: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

export interface RoomReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface ApiRoomMessage {
  id: string;
  content: string;
  type: string;
  createdAt: string;
  sender: {
    id: string;
    handle: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  reactions?: RoomReactionSummary[];
}

export interface ApiRoom {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  joinCode: string;
  maxMembers: number;
  pinnedUrl: string | null;
  pinnedTitle: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  members?: ApiRoomMember[];
  lastMessage?: {
    content: string;
    createdAt: string;
    sender: { handle: string };
  } | null;
  unread?: number;
}

export interface CreateRoomInput {
  name: string;
  description?: string;
  pinnedUrl?: string;
  pinnedTitle?: string;
}

export interface UpdateRoomInput {
  name?: string;
  description?: string;
  pinnedUrl?: string | null;
  pinnedTitle?: string | null;
  maxMembers?: number;
}

async function unwrap<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string })?.error || "Request failed");
  return data as T;
}

export async function createRoom(body: CreateRoomInput): Promise<ApiRoom> {
  const res = await apiFetch(`${API_URL}/rooms`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify(body),
  });
  return unwrap<ApiRoom>(res);
}

export async function joinRoom(code: string): Promise<ApiRoom> {
  const res = await apiFetch(`${API_URL}/rooms/join`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ code }),
  });
  return unwrap<ApiRoom>(res);
}

export async function listRooms(): Promise<{ rooms: ApiRoom[] }> {
  const res = await apiFetch(`${API_URL}/rooms`, { credentials: "include" });
  return unwrap<{ rooms: ApiRoom[] }>(res);
}

export async function getRoom(roomId: string): Promise<ApiRoom> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}`, { credentials: "include" });
  return unwrap<ApiRoom>(res);
}

export async function updateRoom(roomId: string, body: UpdateRoomInput): Promise<ApiRoom> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}`, {
    method: "PATCH",
    credentials: "include",
    body: JSON.stringify(body),
  });
  return unwrap<ApiRoom>(res);
}

export async function deleteRoom(roomId: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}`, {
    method: "DELETE",
    credentials: "include",
  });
  await unwrap(res);
}

export async function leaveRoom(roomId: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}/leave`, {
    method: "POST",
    credentials: "include",
  });
  await unwrap(res);
}

export async function kickMember(roomId: string, userId: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}/kick`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ userId }),
  });
  await unwrap(res);
}

export async function transferOwnership(roomId: string, userId: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}/transfer`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ userId }),
  });
  await unwrap(res);
}

export async function regenerateCode(roomId: string): Promise<{ joinCode: string }> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}/regenerate-code`, {
    method: "POST",
    credentials: "include",
  });
  return unwrap<{ joinCode: string }>(res);
}

export async function getMessages(
  roomId: string,
  cursor?: string,
  take = 50
): Promise<{ messages: ApiRoomMessage[]; nextCursor: string | null }> {
  let url = `${API_URL}/rooms/${roomId}/messages?take=${take}`;
  if (cursor) url += `&cursor=${cursor}`;
  const res = await apiFetch(url, { credentials: "include" });
  return unwrap<{ messages: ApiRoomMessage[]; nextCursor: string | null }>(res);
}

export async function getVoiceToken(roomId: string): Promise<{ token: string; url: string }> {
  const res = await apiFetch(`${API_URL}/rooms/${roomId}/voice-token`, {
    method: "POST",
    credentials: "include",
  });
  return unwrap<{ token: string; url: string }>(res);
}
