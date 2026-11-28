/**
 * A small rosbridge v2 client (the JSON protocol rosbridge_server speaks on ws://<pi>:9090).
 * Topics, service calls and ROS 2 actions; it reconnects by itself and restores
 * subscriptions and advertisements. https://github.com/RobotWebTools/rosbridge_suite/blob/ros2/ROSBRIDGE_PROTOCOL.md
 */

type Json = Record<string, unknown>;

export interface SocketLike {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  send(data: string): void;
  close(): void;
}

export type SocketFactory = (url: string) => SocketLike;

interface Subscription {
  topic: string;
  type: string;
  throttleMs: number;
  listeners: Set<(msg: Json) => void>;
}

interface FragmentedMessage {
  parts: Array<string | undefined>;
  received: number;
  size: number;
  expiresAt: number;
}

export interface ActionHandlers {
  onFeedback?(feedback: Json): void;
  /** status is the action_msgs/GoalStatus code: 4 succeeded, 5 canceled, 6 aborted */
  onResult(status: number, result: Json): void;
}

export const GOAL_STATUS = { SUCCEEDED: 4, CANCELED: 5, ABORTED: 6 } as const;

const OPEN = 1;
const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 5000;
const MAX_FRAGMENT_GROUPS = 8;
const MAX_FRAGMENT_COUNT = 128;
const MAX_MESSAGE_SIZE = 16 * 1024 * 1024;
const FRAGMENT_TIMEOUT_MS = 30_000;

/** rosbridge sends Python's json, which can contain bare NaN / Infinity. */
export function parseRosJson(text: string): Json | null {
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(text.replace(/-?\bInfinity\b|\bNaN\b/g, 'null'));
    } catch {
      return null;
    }
  }
}

export class Rosbridge {
  private socket: SocketLike | null = null;
  private subs = new Map<string, Subscription>();
  private advertised = new Map<string, string>();
  private pending = new Map<string, { resolve(v: Json): void; reject(e: Error): void }>();
  private actions = new Map<string, ActionHandlers>();
  private fragments = new Map<string, FragmentedMessage>();
  private statusListeners = new Set<(connected: boolean) => void>();
  private nextId = 0;
  private retryMs = RECONNECT_MIN_MS;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  connected = false;

  constructor(
    readonly url: string,
    private factory: SocketFactory = (u) => new WebSocket(u) as unknown as SocketLike,
  ) {}

  /** Resolves on the first successful connection; keeps retrying in the background after that. */
  connect(): Promise<void> {
    this.closed = false;
    return new Promise((resolve) => {
      const done = (up: boolean) => {
        if (up) {
          this.statusListeners.delete(done);
          resolve();
        }
      };
      this.statusListeners.add(done);
      this.open();
    });
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.socket?.close();
    this.socket = null;
    this.fragments.clear();
  }

  onStatus(listener: (connected: boolean) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private id(prefix: string) {
    return `${prefix}:${++this.nextId}`;
  }

  private open() {
    let socket: SocketLike;
    try {
      socket = this.factory(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      this.retryMs = RECONNECT_MIN_MS;
      this.connected = true;
      for (const [topic, type] of this.advertised) this.send({ op: 'advertise', topic, type });
      for (const sub of this.subs.values()) this.sendSubscribe(sub);
      for (const l of [...this.statusListeners]) l(true);
    };
    socket.onmessage = (ev) => this.receive(typeof ev.data === 'string' ? ev.data : String(ev.data));
    socket.onerror = () => {};
    socket.onclose = () => {
      const was = this.connected;
      this.connected = false;
      this.socket = null;
      this.fragments.clear();
      for (const p of this.pending.values()) p.reject(new Error('lost the connection to the robot'));
      this.pending.clear();
      for (const a of this.actions.values()) a.onResult(GOAL_STATUS.ABORTED, { error: 'connection lost' });
      this.actions.clear();
      if (was) for (const l of [...this.statusListeners]) l(false);
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.closed) return;
    this.retryTimer = setTimeout(() => this.open(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, RECONNECT_MAX_MS);
  }

  private send(message: Json): boolean {
    if (!this.socket || this.socket.readyState !== OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private sendSubscribe(sub: Subscription) {
    this.send({ op: 'subscribe', id: `sub:${sub.topic}`, topic: sub.topic, type: sub.type, throttle_rate: sub.throttleMs, queue_length: 1 });
  }

  private receive(text: string) {
    let m = parseRosJson(text);
    if (m?.op === 'fragment') m = this.receiveFragment(m);
    if (!m) return;
    switch (m.op) {
      case 'publish': {
        const sub = this.subs.get(m.topic as string);
        if (sub) for (const l of sub.listeners) l(m.msg as Json);
        break;
      }
      case 'service_response': {
        const p = this.pending.get(m.id as string);
        if (!p) break;
        this.pending.delete(m.id as string);
        if (m.result === false) p.reject(new Error(String(m.values ?? 'service call failed')));
        else p.resolve((m.values ?? {}) as Json);
        break;
      }
      case 'action_feedback': {
        this.actions.get(m.id as string)?.onFeedback?.((m.values ?? {}) as Json);
        break;
      }
      case 'action_result': {
        const handlers = this.actions.get(m.id as string);
        if (!handlers) break;
        this.actions.delete(m.id as string);
        const status = typeof m.status === 'number' ? m.status : m.result === false ? GOAL_STATUS.ABORTED : GOAL_STATUS.SUCCEEDED;
        handlers.onResult(status, (m.values ?? {}) as Json);
        break;
      }
    }
  }

  private receiveFragment(message: Json): Json | null {
    const { id, num, total, data } = message;
    if (typeof id !== 'string' || typeof data !== 'string' || typeof num !== 'number' || typeof total !== 'number') return null;
    if (!Number.isInteger(total) || total < 1 || total > MAX_FRAGMENT_COUNT ||
        !Number.isInteger(num) || num < 0 || num >= total) return null;

    const now = Date.now();
    for (const [key, pending] of this.fragments) {
      if (pending.expiresAt <= now) this.fragments.delete(key);
    }

    let group = this.fragments.get(id);
    if (!group) {
      if (this.fragments.size >= MAX_FRAGMENT_GROUPS) return null;
      group = { parts: new Array(total), received: 0, size: 0, expiresAt: now + FRAGMENT_TIMEOUT_MS };
      this.fragments.set(id, group);
    }
    if (group.parts.length !== total || group.parts[num] !== undefined) return null;
    group.size += data.length;
    if (group.size > MAX_MESSAGE_SIZE) {
      this.fragments.delete(id);
      return null;
    }
    group.parts[num] = data;
    group.received += 1;
    if (group.received < total) return null;

    this.fragments.delete(id);
    return parseRosJson(group.parts.join(''));
  }

  subscribe(topic: string, type: string, listener: (msg: Json) => void, throttleMs = 0): () => void {
    let sub = this.subs.get(topic);
    if (!sub) {
      sub = { topic, type, throttleMs, listeners: new Set() };
      this.subs.set(topic, sub);
      this.sendSubscribe(sub);
    }
    sub.listeners.add(listener);
    return () => {
      sub!.listeners.delete(listener);
      if (sub!.listeners.size === 0) {
        this.subs.delete(topic);
        this.send({ op: 'unsubscribe', id: `sub:${topic}`, topic });
      }
    };
  }

  publish(topic: string, type: string, msg: Json): boolean {
    if (!this.advertised.has(topic)) {
      this.advertised.set(topic, type);
      this.send({ op: 'advertise', topic, type });
    }
    return this.send({ op: 'publish', topic, msg });
  }

  callService(service: string, type: string, args: Json = {}): Promise<Json> {
    const id = this.id('call');
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      if (!this.send({ op: 'call_service', id, service, type, args })) {
        this.pending.delete(id);
        reject(new Error('not connected to the robot'));
      }
    });
  }

  /** Returns the goal id, or null if not connected. */
  sendActionGoal(action: string, actionType: string, args: Json, handlers: ActionHandlers): string | null {
    const id = this.id('goal');
    this.actions.set(id, handlers);
    if (!this.send({ op: 'send_action_goal', id, action, action_type: actionType, args, feedback: true })) {
      this.actions.delete(id);
      return null;
    }
    return id;
  }

  cancelActionGoal(action: string, id: string): void {
    this.send({ op: 'cancel_action_goal', id, action });
  }
}
