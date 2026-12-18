import { voiceIceServers } from "./config.js";

const ICE_GATHER_TIMEOUT_MS = 15000;

function waitForIceGathering(peer) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = (timedOut = false) => {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", check);
      if (timedOut) reject(new Error("ICE candidate gathering timed out"));
      else resolve();
    };
    const check = () => {
      if (peer.iceGatheringState === "complete") finish();
    };
    const timer = setTimeout(() => finish(true), ICE_GATHER_TIMEOUT_MS);
    peer.addEventListener("icegatheringstatechange", check);
    check();
  });
}

export function createVoiceChat({ socket, audio, onChange }) {
  let peer = null;
  let stream = null;
  let joined = false;
  let muted = false;
  let generation = 0;
  let status = "Voice is off";
  let answerTimer = null;
  let playbackBlocked = false;
  let available = false;
  let capabilityTimer = null;

  const update = (message = status) => {
    status = message;
    onChange({ joined, muted, status, playbackBlocked, available, micReady: Boolean(stream) });
  };

  function cleanup(sendLeave = false) {
    generation++;
    clearTimeout(answerTimer);
    answerTimer = null;
    if (sendLeave && joined) socket.emit("voice-leave");
    joined = false;
    muted = false;
    playbackBlocked = false;
    peer?.close();
    peer = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    audio.pause();
    audio.srcObject = null;
    update("Voice is off");
  }

  async function join() {
    if (joined) return;
    if (!available) {
      update("Voice needs server support.");
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      update("Microphone access requires HTTPS or localhost.");
      return;
    }
    if (!window.RTCPeerConnection) {
      update("WebRTC is unavailable in this browser.");
      return;
    }

    cleanup();
    joined = true;
    const attempt = generation;
    update("Requesting microphone…");
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      if (attempt !== generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      update("Connecting voice…");
      peer = new RTCPeerConnection({ iceServers: voiceIceServers() });
      peer.ontrack = (event) => {
        if (attempt !== generation) return;
        audio.srcObject = event.streams[0] || new MediaStream([event.track]);
        audio.play().catch(() => {
          playbackBlocked = true;
          update("Open chat and tap Play voice to hear the room.");
        });
      };
      peer.onconnectionstatechange = () => {
        if (attempt !== generation) return;
        if (peer.connectionState === "connected") update("Voice connected");
        else if (peer.connectionState === "failed") {
          cleanup(true);
          update("Voice connection failed. Try joining again.");
        } else if (peer.connectionState === "disconnected") update("Voice reconnecting…");
      };
      stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      update("Connecting voice…");
      await waitForIceGathering(peer);
      if (attempt !== generation) return;
      socket.emit("offer", { sdp: peer.localDescription.toJSON() });
      answerTimer = setTimeout(() => {
        if (attempt !== generation || peer?.remoteDescription) return;
        cleanup(true);
        update("Voice server did not answer. Try again later.");
      }, 20000);
    } catch (error) {
      if (attempt !== generation) return;
      cleanup(true);
      update(error.name === "NotAllowedError"
        ? "Microphone permission was denied."
        : `Could not join voice: ${error.message}`);
    }
  }

  async function receiveAnswer(data) {
    const description = data?.sdp;
    if (!joined || !peer || !description || description.type !== "answer") return;
    const attempt = generation;
    try {
      clearTimeout(answerTimer);
      await peer.setRemoteDescription(description);
      if (attempt !== generation) return;
      update("Waiting for voice connection…");
    } catch (error) {
      if (attempt !== generation) return;
      cleanup(true);
      update(`Voice negotiation failed: ${error.message}`);
    }
  }

  function toggleMute() {
    if (!joined || !stream) return;
    muted = !muted;
    stream.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    update(muted ? "Microphone muted" : "Microphone on");
  }

  async function resumePlayback() {
    try {
      await audio.play();
      playbackBlocked = false;
      update("Voice connected");
    } catch {
      update("Browser blocked voice playback. Tap Play voice again.");
    }
  }

  socket.on("answer", receiveAnswer);
  socket.on("voice-answer", receiveAnswer);
  socket.on("connect", () => {
    available = false;
    update("Checking voice support…");
    socket.emit("voice-hello");
    clearTimeout(capabilityTimer);
    capabilityTimer = setTimeout(() => {
      if (!available) update("Voice needs a server update.");
    }, 4000);
  });
  socket.on("voice-ready", () => {
    clearTimeout(capabilityTimer);
    available = true;
    update("Voice is ready. Join when you want to talk.");
  });
  socket.on("voice-error", (data) => {
    cleanup(true);
    update(data?.error || "Voice server rejected the connection.");
  });
  socket.on("error", (data) => {
    if (!joined) return;
    cleanup(true);
    update(data?.error || "Voice server rejected the connection.");
  });
  socket.on("disconnect", () => {
    clearTimeout(capabilityTimer);
    available = false;
    if (joined) {
      cleanup();
      update("Voice disconnected. Join again after reconnection.");
    } else update("Voice disconnected.");
  });

  update();
  return { join, leave: () => cleanup(true), toggleMute, resumePlayback };
}
