import { create } from "zustand";
import {
  api,
  errorMessage,
  type BroadcastStatus,
  type ChannelContext,
  type ChannelsResponse,
  type Diagnostics,
  type MediaItem,
  type Settings,
} from "./api";

interface StudioStore {
  status: BroadcastStatus | null;
  library: MediaItem[];
  queue: MediaItem[];
  settings: Settings | null;
  diagnostics: Diagnostics | null;
  channels: ChannelContext[];
  activeChannelId: string;
  connected: boolean;
  connectionError: string | null;
  refresh: () => Promise<void>;
  poll: () => Promise<void>;
  switchChannel: (channelId: string) => Promise<void>;
  createChannel: (name: string, id?: string) => Promise<void>;
  deleteChannel: (channelId: string) => Promise<void>;
}

export const useStudio = create<StudioStore>((set, get) => ({
  status: null,
  library: [],
  queue: [],
  settings: null,
  diagnostics: null,
  channels: [],
  activeChannelId: "default",
  connected: false,
  connectionError: null,
  refresh: async () => {
    try {
      const [status, library, queue, settings, diagnostics, channelsRes] =
        await Promise.all([
          api<BroadcastStatus>("/api/status"),
          api<MediaItem[]>("/api/library"),
          api<MediaItem[]>("/api/queue"),
          api<Settings>("/api/settings"),
          api<Diagnostics>("/api/diagnostics"),
          api<ChannelsResponse>("/api/channels"),
        ]);
      set({
        status,
        library,
        queue,
        settings,
        diagnostics,
        channels: channelsRes.channels,
        activeChannelId: channelsRes.activeChannelId,
        connected: true,
        connectionError: null,
      });
    } catch (error) {
      set({ connected: false, connectionError: errorMessage(error) });
    }
  },
  poll: async () => {
    if (!get().connected) return get().refresh();
    try {
      const status = await api<BroadcastStatus>("/api/status");
      set({ status, connected: true, connectionError: null });
    } catch (error) {
      set({ connected: false, connectionError: errorMessage(error) });
    }
  },
  switchChannel: async (channelId: string) => {
    await api("/api/channels/switch", "POST", { channelId });
    await get().refresh();
  },
  createChannel: async (name: string, id?: string) => {
    await api("/api/channels", "POST", { name, ...(id ? { id } : {}) });
    await get().refresh();
  },
  deleteChannel: async (channelId: string) => {
    await api(`/api/channels/${channelId}`, "DELETE");
    await get().refresh();
  },
}));
