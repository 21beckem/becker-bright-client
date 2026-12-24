/** Everything the core needs from the device it runs on. Each app supplies its own. */
export interface HttpRequest {
  method: 'GET' | 'POST' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  bodyText: string;
}

export interface PendingHttpRequest {
  /** Resolves for any HTTP status. Rejects only when no response arrived. */
  response: Promise<HttpResponse>;
  abort(): void;
}

export interface CodecList { videoCodecs: string[]; audioCodecs: string[] }

export interface PlaybackCapabilities {
  /** Original files the device can play as they are. */
  directPlay: (CodecList & { container: string })[];
  /** Codecs it can play when the server repackages or converts to HLS. */
  streaming: CodecList;
}

export interface Platform {
  playbackCapabilities(): PlaybackCapabilities;
  http: { send(request: HttpRequest): PendingHttpRequest };
  storage: {
    read(key: string): Promise<string | undefined>;
    write(key: string, value: string): Promise<void>;
  };
  timers: {
    /** Runs the callback later and returns a function that cancels it. */
    schedule(callback: () => void, delayMilliseconds: number): () => void;
  };
  device: { clientName: string; clientVersion: string; deviceName: string; deviceId: string };
  logger: { warn(message: string): void };
}
