import { websocketUrl } from "./config.js";

// A small event interface keeps the rest of the browser app independent of a
// realtime library. Messages use { event, data } over a native WebSocket.
export function createRoomSocket() {
  const listeners = new Map();
  let connection;
  let closed = false;
  let retryTimer;

  function notify(event, data) {
    for (const callback of listeners.get(event) || []) callback(data);
  }

  function connect() {
    if (closed) return;
    connection = new WebSocket(websocketUrl());
    connection.addEventListener("open", () => notify("connect"));
    connection.addEventListener("message", ({ data }) => {
      try {
        const message = JSON.parse(data);
        if (typeof message.event === "string") notify(message.event, message.data);
        // Voice signaling may arrive as a top-level { type, sdp } message.
        else if (typeof message.type === "string") notify(message.type, message);
      } catch (error) {
        console.error("Invalid room message", error);
      }
    });
    connection.addEventListener("error", () =>
      notify("connect_error", new Error("WebSocket connection failed")),
    );
    connection.addEventListener("close", () => {
      notify("disconnect");
      if (!closed) retryTimer = window.setTimeout(connect, 1000);
    });
  }

  connect();
  return {
    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(callback);
    },
    emit(event, data) {
      if (connection?.readyState === WebSocket.OPEN) {
        connection.send(JSON.stringify({ event, data }));
      }
    },
    close() {
      closed = true;
      window.clearTimeout(retryTimer);
      connection?.close();
    },
  };
}
