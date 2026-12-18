import {
  getSavedTracks,
  removeSavedTrack,
  selectSavedTrack,
  toggleTrackLike,
  uploadTrack,
} from "./api.js";
import { createParticleWaveform } from "./particle-waveform.js";
import { apiUrl } from "./config.js";
import { createRoomSocket } from "./room-socket.js";
import { createVoiceChat } from "./voice-chat.js";

function all() {
  const audio = document.getElementById("audio");
  const fileInput = document.getElementById("fileInput");
  const uploadSection = document.getElementById("uploadSection");
  const playPauseBtn = document.getElementById("playPauseBtn");
  const playIcon = document.getElementById("playIcon");
  const pauseIcon = document.getElementById("pauseIcon");
  const seekBar = document.getElementById("seekBar");
  const currentTimeEl = document.getElementById("currentTime");
  const durationEl = document.getElementById("duration");
  const volumeBar = document.getElementById("volumeBar");
  const trackNameEl = document.getElementById("trackName");
  const usersCountEl = document.getElementById("usersCount");
  const roleBadgeEl = document.getElementById("roleBadge");
  const connectionStatus = document.getElementById("connectionStatus");
  const statusText = connectionStatus.querySelector(".status-text");
  const handOverWrap = document.getElementById("handOverWrap");
  const handOverLabel = document.getElementById("handOverLabel");
  const handOverList = document.getElementById("handOverList");
  const savedList = document.getElementById("savedList");
  const savedEmpty = document.getElementById("savedEmpty");
  const coverBackdrop = document.getElementById("coverBackdrop");
  const nowPlayingCover = document.getElementById("nowPlayingCover");
  const nowPlayingPlaceholder = document.getElementById(
    "nowPlayingPlaceholder",
  );
  const nowPlayingImg = document.getElementById("nowPlayingImg");
  const nowPlayingName = document.getElementById("nowPlayingName");
  const nowPlayingArtist = document.getElementById("nowPlayingArtist");
  const nowPlayingSection = document.getElementById("nowPlayingSection");
  const trackArtistEl = document.getElementById("trackArtist");
  const libraryCount = document.getElementById("libraryCount");
  const waveformCanvas = document.getElementById("waveformCanvas");
  const loginGate = document.getElementById("loginGate");
  const loginForm = document.getElementById("loginForm");
  const displayNameInput = document.getElementById("displayNameInput");
  const loginError = document.getElementById("loginError");
  const declineAudioBtn = document.getElementById("declineAudioBtn");
  const userBadge = document.getElementById("userBadge");
  const userNameEl = document.getElementById("userName");
  const userAvatar = document.getElementById("userAvatar");
  const chatFeed = document.getElementById("chatFeed");
  const chatEmpty = document.getElementById("chatEmpty");
  const chatForm = document.getElementById("chatForm");
  const chatInput = document.getElementById("chatInput");
  const chatSend = document.getElementById("chatSend");
  const chatHint = document.getElementById("chatHint");
  const voiceAudio = document.getElementById("voiceAudio");
  const voiceJoin = document.getElementById("voiceJoin");
  const voiceMute = document.getElementById("voiceMute");
  const voicePlay = document.getElementById("voicePlay");
  const voiceLeave = document.getElementById("voiceLeave");
  const voiceStatus = document.getElementById("voiceStatus");

  const POSITION_SYNC_INTERVAL_MS = 2500;
  const SEEK_SYNC_THRESHOLD = 1.5;

  let socket = null;
  let voice = null;
  let voiceAvailable = false;
  let isConnected = false;
  const pendingEchoes = [];
  let isHost = false;
  let hostId = null;
  let hostRequestIds = [];
  let positionSyncTimer = null;
  let isSeekingBySync = false;

  let wasPlayingBeforeHidden = false;
  const USER_NAME_KEY = "fly-together-display-name";
  let currentUserName = "";
  let roomEntered = false;
  const pendingUploads = new Set();
  const waveform = createParticleWaveform({ audio, canvas: waveformCanvas });

  function storedUserName() {
    try {
      return (localStorage.getItem(USER_NAME_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function saveUserName(name) {
    try {
      localStorage.setItem(USER_NAME_KEY, name);
    } catch {
      // The room still works when storage is disabled.
    }
  }

  function updateUserBadge(name) {
    currentUserName = name;
    if (userNameEl) userNameEl.textContent = name || "Guest";
    if (userAvatar)
      userAvatar.textContent = name ? name.charAt(0).toUpperCase() : "?";
  }

  function openLogin() {
    if (!loginGate || !displayNameInput) return;
    loginGate.hidden = false;
    document.body.classList.add("login-open");
    displayNameInput.value = currentUserName;
    if (loginError) loginError.textContent = "";
    requestAnimationFrame(() => displayNameInput.focus());
  }

  function closeLogin() {
    if (!loginGate) return;
    loginGate.hidden = true;
    document.body.classList.remove("login-open");
  }

  function setupLogin() {
    const savedName = storedUserName();
    updateUserBadge(savedName);
    openLogin();
    statusText.textContent = "Waiting for approval";

    loginForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = displayNameInput.value.trim().replace(/\s+/g, " ");
      if (name.length < 2) {
        if (loginError)
          loginError.textContent = "Please enter at least two characters.";
        displayNameInput.focus();
        return;
      }
      updateUserBadge(name);
      saveUserName(name);
      waveform.initialize();
      if (waveform.isSuspended()) {
        try {
          await waveform.resume();
        } catch {
          if (loginError) {
            loginError.textContent =
              "Your browser did not enable audio. Please try again.";
          }
          return;
        }
      }
      closeLogin();
      if (roomEntered) refreshSavedList();
      else enterRoom();
    });

    declineAudioBtn?.addEventListener("click", () => {
      if (loginError) {
        loginError.textContent =
          "Autoplay approval is required to enter this listening room.";
      }
    });

    userBadge?.addEventListener("click", openLogin);
  }

  function enterRoom() {
    if (roomEntered) return;
    roomEntered = true;
    statusText.textContent = "Connecting…";
    setupVisibilityHandling();
    initSocket();
    refreshSavedList();
    const mobileLayout = window.matchMedia("(max-width: 820px)");
    const syncWaveformMotion = () => {
      if (mobileLayout.matches) waveform.stop();
      else waveform.start();
    };
    mobileLayout.addEventListener("change", syncWaveformMotion);
    syncWaveformMotion();
  }

  function setupVisibilityHandling() {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        wasPlayingBeforeHidden = audio.src && !audio.paused;
      } else {
        if (waveform.isSuspended()) {
          waveform.resume().catch(() => {});
        }
        if (wasPlayingBeforeHidden && audio.src && audio.paused) {
          waveform.initialize();
          if (waveform.isSuspended()) {
            waveform
              .resume()
              .then(() => {
                audio.play().catch(() => {});
                if (socket) socket.emit("play");
              })
              .catch(() => {});
          } else {
            audio.play().catch(() => {});
            if (socket) socket.emit("play");
          }
          wasPlayingBeforeHidden = false;
        }
      }
    });
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function setConnectionStatus(connected) {
    isConnected = connected;
    connectionStatus.classList.toggle("connected", connected);
    connectionStatus.classList.toggle("disconnected", !connected);
    statusText.textContent = connected ? "Connected" : "Disconnected";
    if (chatSend) chatSend.disabled = !connected;
    if (voiceJoin) voiceJoin.disabled = !connected || !voiceAvailable;
    if (chatHint)
      chatHint.textContent = connected
        ? "Messages are shared with everyone in the room."
        : "Reconnect to send a message.";
  }

  function addChatMessage(text, sender, own = false) {
    const nearBottom =
      chatFeed.scrollHeight - chatFeed.scrollTop - chatFeed.clientHeight < 80;
    chatEmpty.hidden = true;
    const item = document.createElement("div");
    item.className = `chat-message${own ? " is-own" : ""}`;
    const meta = document.createElement("div");
    meta.className = "chat-message-meta";
    const name = document.createElement("span");
    name.textContent = own ? "You" : sender || "Listener";
    const time = document.createElement("time");
    time.textContent = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date());
    meta.append(name, time);
    const bubble = document.createElement("p");
    bubble.className = "chat-bubble";
    bubble.textContent = text;
    item.append(meta, bubble);
    chatFeed.appendChild(item);
    if (chatFeed.querySelectorAll(".chat-message").length > 200)
      chatFeed.querySelector(".chat-message")?.remove();
    if (own || nearBottom)
      requestAnimationFrame(() => {
        chatFeed.scrollTop = chatFeed.scrollHeight;
      });
  }

  function receiveChatMessage(data) {
    const text =
      typeof data === "string" ? data : (data?.text ?? data?.message);
    if (typeof text !== "string" || !text.trim()) return;
    const pendingIndex = pendingEchoes.findIndex(
      (entry) => entry.text === text,
    );
    if (pendingIndex !== -1) {
      const [pending] = pendingEchoes.splice(pendingIndex, 1);
      window.clearTimeout(pending.timer);
      return;
    }
    const sender =
      typeof data === "object"
        ? (data?.senderName ?? data?.sender ?? data?.name)
        : "";
    addChatMessage(text, typeof sender === "string" ? sender : "");
  }

  function setupChat() {
    chatForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = chatInput.value.trim();
      if (!text || !isConnected || !socket) return;
      socket.emit("text-message", text);
      addChatMessage(text, currentUserName, true);
      chatInput.value = "";
      const pending = { text, timer: null };
      pending.timer = window.setTimeout(() => {
        const index = pendingEchoes.indexOf(pending);
        if (index !== -1) pendingEchoes.splice(index, 1);
      }, 10000);
      pendingEchoes.push(pending);
      chatInput.focus();
    });
  }

  function setRole(host) {
    isHost = host;
    roleBadgeEl.textContent = isHost ? "Host" : "Listener";
    roleBadgeEl.className = "role-badge " + (isHost ? "host" : "listener");
    if (uploadSection) uploadSection.style.visibility = "visible";
    if (handOverWrap) handOverWrap.style.display = isHost ? "block" : "none";
    updateHandOverUI();
  }

  function updateUsersCount(count) {
    usersCountEl.textContent =
      count === 1 ? "1 listener" : `${count} listeners`;
  }

  function updateHandOverUI() {
    if (!handOverLabel || !handOverList) return;
    const count = hostRequestIds.length;
    handOverLabel.textContent =
      count === 0
        ? "No requests to be host"
        : count === 1
          ? "1 person wants to be host"
          : `${count} people want to be host`;
    handOverList.textContent = "";
    hostRequestIds.forEach((id, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-secondary btn-hand-over";
      btn.textContent = `Hand over to requester ${i + 1}`;
      btn.addEventListener("click", () => {
        if (socket) socket.emit("hand-over-host", id);
      });
      handOverList.appendChild(btn);
    });
  }

  function setCover(coverDataUrl) {
    if (coverDataUrl?.startsWith("/")) coverDataUrl = apiUrl(coverDataUrl);
    if (coverBackdrop) {
      if (coverDataUrl) {
        coverBackdrop.style.backgroundImage = `url(${coverDataUrl})`;
        coverBackdrop.classList.add("has-cover");
      } else {
        coverBackdrop.style.backgroundImage = "";
        coverBackdrop.classList.remove("has-cover");
      }
    }
    if (nowPlayingImg && nowPlayingPlaceholder) {
      if (coverDataUrl) {
        nowPlayingImg.onerror = () => {
          setCover(null);
        };
        nowPlayingImg.src = coverDataUrl;
        nowPlayingImg.hidden = false;
        nowPlayingPlaceholder.hidden = true;
      } else {
        nowPlayingImg.onerror = null;
        nowPlayingImg.removeAttribute("src");
        nowPlayingImg.hidden = true;
        nowPlayingPlaceholder.hidden = false;
      }
    }
  }

  function loadTrack(url, name, artist, coverDataUrl, autoPlay) {
    const displayName = name || "Current track";
    const displayArtist = artist || "Unknown artist";
    trackNameEl.textContent = displayName;
    if (trackArtistEl) trackArtistEl.textContent = displayArtist;
    if (nowPlayingName) nowPlayingName.textContent = displayName;
    if (nowPlayingArtist) nowPlayingArtist.textContent = displayArtist;
    setCover(coverDataUrl || null);
    audio.src = url ? apiUrl(url) : "";
    seekBar.value = 0;
    seekBar.style.setProperty("--progress", "0%");
    currentTimeEl.textContent = "0:00";
    durationEl.textContent = "0:00";
    playPauseBtn.disabled = !url;
    if (url) {
      audio.load();
      if (autoPlay) {
        waveform.initialize();
        waveform.resume().catch(() => {});
        audio.play().catch(() => {});
        if (socket) socket.emit("play");
      }
    }
  }

  async function fetchSavedTracks() {
    try {
      return await getSavedTracks();
    } catch {
      return [];
    }
  }

  const playIconSvg =
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const downloadIconSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
  const removeIconSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';
  const heartIconSvg =
    '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"/></svg>';

  function applyLikeState(button, likes) {
    if (!button) return;
    const safeLikes = Array.isArray(likes) ? likes : [];
    const liked = safeLikes.some(
      (name) =>
        typeof name === "string" &&
        name.toLowerCase() === currentUserName.toLowerCase(),
    );
    button.classList.toggle("is-liked", liked);
    button.setAttribute("aria-pressed", String(liked));
    button.title = liked ? "Unlike this song" : "Like this song";
    const count = button.querySelector(".like-count");
    if (count) count.textContent = String(safeLikes.length);
  }

  function renderSavedList(tracks) {
    if (!savedList || !savedEmpty) return;
    if (libraryCount) {
      const count = tracks.length;
      libraryCount.textContent = `${String(count).padStart(2, "0")} ${count === 1 ? "track" : "tracks"}`;
    }
    const scrollY = window.scrollY;
    const cards = document.createDocumentFragment();
    for (const card of [...pendingUploads].reverse()) cards.appendChild(card);
    if (tracks.length === 0) {
      savedList.replaceChildren(cards);
      savedEmpty.style.display = pendingUploads.size ? "none" : "block";
      if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
      return;
    }
    savedEmpty.style.display = "none";
    // Newest first
    const sorted = [...tracks].sort((a, b) => {
      const aAt = a.savedAt ? new Date(a.savedAt).getTime() : 0;
      const bAt = b.savedAt ? new Date(b.savedAt).getTime() : 0;
      return bAt - aAt;
    });
    sorted.forEach((t) => {
      const card = document.createElement("div");
      card.className = "saved-card";
      const coverUrl = t?.metadata.coverUrl || null;
      const name =
        t?.metadata?.title || t.originalName || t.filename || "Track";
      const artist = t?.metadata?.artist || "Unknown Artist";
      const likes = Array.isArray(t.likes) ? t.likes : [];
      const safeName = name
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/"/g, "&quot;");
      const safeArtist = artist
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/"/g, "&quot;");
      const coverMarkup = coverUrl
        ? `<img src="${apiUrl(coverUrl)}" class="saved-card-cover-icon" alt="" loading="lazy" decoding="async" />`
        : '<span class="saved-card-cover-fallback" aria-hidden="true">♪</span>';
      card.innerHTML = `
        <div class="saved-card-cover-wrap">
          <div class="saved-card-cover">
              ${coverMarkup}
          </div>
          <button type="button" class="btn saved-card-play-overlay" title="Set as current track for everyone" aria-label="Play">
            ${playIconSvg}
          </button>
        </div>
        <div class="saved-card-body">
          <div class="saved-card-body-left">
          <div class="saved-item-name" title="${safeName}">${safeName}</div>
          <div class="saved-item-artist" title="${safeArtist}">${safeArtist}</div>
          </div>
          <div class="saved-item-actions"></div>
        </div>
      `;
      const actions = card.querySelector(".saved-item-actions");
      const playBtn = card.querySelector(".saved-card-play-overlay");
      playBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        try {
          const track = await selectSavedTrack(t.id);
          const coverUrl = track?.metadata.coverUrl || null;
          const name =
            track?.metadata?.title ||
            track.originalName ||
            track.filename ||
            "Track";
          const artist = track?.metadata?.artist || "Unknown Artist";
          if (track.url) loadTrack(track.url, name, artist, coverUrl, true);
        } catch (e) {
          console.error(e);
        }
      });

      const downloadLink = document.createElement("a");
      downloadLink.href = apiUrl(
        `/api/saved/${encodeURIComponent(t.id)}/download`,
      );
      downloadLink.download = t.originalName || "track";
      downloadLink.className = "btn btn-saved-action btn-saved-download";
      downloadLink.title = "Download file";
      downloadLink.setAttribute("aria-label", `Download ${name}`);
      downloadLink.innerHTML = downloadIconSvg;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-saved-action btn-saved-remove";
      removeBtn.title = "Remove from saved list";
      removeBtn.setAttribute("aria-label", `Delete ${name}`);
      removeBtn.innerHTML = removeIconSvg;
      removeBtn.addEventListener("click", async () => {
        try {
          await removeSavedTrack(t.id);
          await refreshSavedList();
        } catch (e) {
          console.error(e);
        }
      });

      const likeBtn = document.createElement("button");
      likeBtn.type = "button";
      likeBtn.className = "btn btn-saved-action btn-saved-like";
      likeBtn.dataset.trackId = t.id;
      likeBtn.innerHTML = `${heartIconSvg}<span class="like-count">${likes.length}</span>`;
      applyLikeState(likeBtn, likes);
      likeBtn.addEventListener("click", async () => {
        if (!currentUserName) {
          openLogin();
          return;
        }
        likeBtn.disabled = true;
        try {
          const result = await toggleTrackLike(t.id, currentUserName);
          applyLikeState(likeBtn, result.likes);
        } catch (error) {
          console.error(error);
        } finally {
          likeBtn.disabled = false;
        }
      });

      actions.appendChild(likeBtn);
      actions.appendChild(downloadLink);
      actions.appendChild(removeBtn);
      cards.appendChild(card);
    });
    savedList.replaceChildren(cards);
    if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
  }

  async function refreshSavedList() {
    const tracks = await fetchSavedTracks();
    renderSavedList(tracks);
  }

  function applyPlaybackState(playing, currentTime) {
    if (isSeekingBySync) return;
    if (
      Number.isFinite(currentTime) &&
      Math.abs(audio.currentTime - currentTime) > SEEK_SYNC_THRESHOLD
    ) {
      audio.currentTime = currentTime;
      seekBar.value = audio.duration ? (currentTime / audio.duration) * 100 : 0;
      currentTimeEl.textContent = formatTime(currentTime);
    }
    if (playing && audio.src && audio.paused) {
      audio.play().catch(() => {});
    } else if (!playing && !audio.paused) {
      audio.pause();
    }
  }

  function startPositionSync() {
    stopPositionSync();
    positionSyncTimer = setInterval(() => {
      if (!socket || !isHost || !audio.src) return;
      if (audio.readyState >= 2) {
        socket.emit("position", {
          currentTime: audio.currentTime,
          duration: audio.duration,
        });
      }
    }, POSITION_SYNC_INTERVAL_MS);
  }

  function stopPositionSync() {
    if (positionSyncTimer) {
      clearInterval(positionSyncTimer);
      positionSyncTimer = null;
    }
  }

  function initSocket() {
    socket = createRoomSocket();
    voice = createVoiceChat({
      socket,
      audio: voiceAudio,
      onChange: ({
        joined,
        muted,
        status,
        playbackBlocked,
        available,
        micReady,
      }) => {
        voiceAvailable = available;
        voiceStatus.textContent = status;
        voiceJoin.hidden = joined;
        voiceJoin.disabled = !isConnected || !available;
        voiceMute.hidden = !joined;
        voiceMute.disabled = !micReady;
        voicePlay.hidden = !joined || !playbackBlocked;
        voiceLeave.hidden = !joined;
        voiceMute.textContent = muted ? "Mic off" : "Mic on";
        voiceMute.setAttribute("aria-pressed", String(!muted));
        voiceMute.classList.toggle("is-on", !muted);
      },
    });
    socket.on("connect_error", (err) => {
      console.error("Socket connect_error:", err.message);
      setConnectionStatus(false);
      statusText.textContent =
        "Connection failed — check that the Go backend is running";
    });

    socket.on("connect", () => setConnectionStatus(true));
    socket.on("disconnect", () => setConnectionStatus(false));
    socket.on("connect_error", () => setConnectionStatus(false));
    socket.on("text-message", receiveChatMessage);

    socket.on("role", (data) => {
      isHost = data.isHost;
      hostId = data.hostId;
      setRole(data.isHost);
      if (data.isHost) startPositionSync();
      else stopPositionSync();
    });

    socket.on("state-sync", (data) => {
      if (data.track) {
        const track = data.track;
        const coverUrl = track?.metadata.coverUrl || null;
        const name =
          track?.metadata?.title ||
          track.originalName ||
          track.filename ||
          "Track";
        const artist = track?.metadata?.artist || "Unknown Artist";
        loadTrack(data.track.url, name, artist, coverUrl, true);
      }
      applyPlaybackState(data.playing, data.currentTime);
      if (data.duration) {
        durationEl.textContent = formatTime(data.duration);
        if (audio.duration) seekBar.max = 100;
      }
    });

    socket.on("track-changed", (track) => {
      const coverUrl = track?.metadata.coverUrl || null;
      const name =
        track?.metadata?.title ||
        track.originalName ||
        track.filename ||
        "Track";
      const artist = track?.metadata?.artist || "Unknown Artist";
      if (track) loadTrack(track.url, name, artist, coverUrl, true);
    });

    socket.on("play", (data) => {
      if (audio.src) {
        if (Number.isFinite(data?.currentTime)) {
          isSeekingBySync = true;
          audio.currentTime = data.currentTime;
          if (audio.duration)
            seekBar.value = (data.currentTime / audio.duration) * 100;
          currentTimeEl.textContent = formatTime(data.currentTime);
          setTimeout(() => {
            isSeekingBySync = false;
          }, 100);
        }
        waveform.resume().catch(() => {});
        audio.play().catch(() => {});
      }
    });

    socket.on("pause", (data) => {
      if (Number.isFinite(data?.currentTime)) {
        isSeekingBySync = true;
        audio.currentTime = data.currentTime;
        if (audio.duration)
          seekBar.value = (data.currentTime / audio.duration) * 100;
        currentTimeEl.textContent = formatTime(data.currentTime);
        setTimeout(() => {
          isSeekingBySync = false;
        }, 100);
      }
      audio.pause();
    });
    socket.on("seek", (time) => {
      isSeekingBySync = true;
      audio.currentTime = time;
      if (audio.duration) seekBar.value = (time / audio.duration) * 100;
      currentTimeEl.textContent = formatTime(time);
      setTimeout(() => {
        isSeekingBySync = false;
      }, 100);
    });

    socket.on("position-sync", (data) => {
      if (isHost) return;
      if (
        Number.isFinite(data.currentTime) &&
        Math.abs(audio.currentTime - data.currentTime) > SEEK_SYNC_THRESHOLD
      ) {
        isSeekingBySync = true;
        audio.currentTime = data.currentTime;
        if (audio.duration)
          seekBar.value = (data.currentTime / audio.duration) * 100;
        currentTimeEl.textContent = formatTime(data.currentTime);
        setTimeout(() => {
          isSeekingBySync = false;
        }, 100);
      }
      if (Number.isFinite(data.duration)) {
        durationEl.textContent = formatTime(data.duration);
      }
    });

    socket.on("users-count", updateUsersCount);
    socket.on("track-liked", ({ trackId, likes }) => {
      const button = savedList?.querySelector(
        `.btn-saved-like[data-track-id="${window.CSS.escape(String(trackId))}"]`,
      );
      applyLikeState(button, likes);
    });
  }

  // File upload (anyone can select a song)
  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    fileInput.value = "";
    const card = document.createElement("div");
    card.className = "saved-card saved-card-uploading";
    card.style.setProperty("--upload-progress", "0%");
    card.innerHTML = `
      <div class="saved-card-cover-wrap">
        <div class="saved-card-cover saved-card-upload-cover" aria-hidden="true">♪</div>
      </div>
      <div class="saved-card-body">
        <div class="saved-card-body-left">
          <div class="saved-item-name"></div>
          <div class="saved-item-artist" role="status" aria-live="polite">Uploading · 0%</div>
        </div>
      </div>
    `;
    card.querySelector(".saved-item-name").textContent = file.name;
    const status = card.querySelector(".saved-item-artist");
    pendingUploads.add(card);
    savedList.prepend(card);
    savedEmpty.style.display = "none";
    try {
      const data = await uploadTrack(file, (fraction) => {
        const percent = Math.min(100, Math.max(0, Math.round(fraction * 100)));
        card.style.setProperty("--upload-progress", `${percent}%`);
        status.textContent =
          percent === 100 ? "Saving song…" : `Uploading · ${percent}%`;
      });
      if (data.url) {
        loadTrack(
          data.url,
          data.metadata?.title || data.originalName || file.name,
          data.metadata?.artist || "Unknown artist",
          data.metadata?.coverUrl || null,
          true,
        );
        await refreshSavedList();
      }
    } catch (err) {
      console.error(err);
      trackNameEl.textContent = "Upload failed";
      if (nowPlayingName) nowPlayingName.textContent = "Upload failed";
    } finally {
      pendingUploads.delete(card);
      card.remove();
      if (!savedList.children.length) savedEmpty.style.display = "block";
    }
  });

  // Play / Pause (anyone can control)
  playPauseBtn.addEventListener("click", () => {
    if (!audio.src || !socket) return;
    if (audio.paused) {
      waveform.initialize();
      waveform.resume().catch(() => {});
      audio.play().catch(() => {});
      socket.emit("play");
    } else {
      audio.pause();
      socket.emit("pause");
    }
  });

  audio.addEventListener("play", () => {
    playIcon.classList.add("icon-hidden");
    pauseIcon.classList.remove("icon-hidden");
    nowPlayingSection?.classList.add("is-playing");
  });
  audio.addEventListener("pause", () => {
    pauseIcon.classList.add("icon-hidden");
    playIcon.classList.remove("icon-hidden");
    nowPlayingSection?.classList.remove("is-playing");
  });

  // Seek bar (anyone can control)
  seekBar.addEventListener("input", () => {
    if (!audio.duration || isSeekingBySync) return;
    const pct = Number(seekBar.value);
    seekBar.style.setProperty("--progress", `${pct}%`);
    const time = (pct / 100) * audio.duration;
    currentTimeEl.textContent = formatTime(time);
    audio.currentTime = time;
    if (socket) socket.emit("seek", time);
  });

  audio.addEventListener("timeupdate", () => {
    if (isSeekingBySync || !audio.duration) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    if (Math.abs(pct - Number(seekBar.value)) > 0.5) {
      seekBar.value = pct;
      seekBar.style.setProperty("--progress", `${pct}%`);
    }
    currentTimeEl.textContent = formatTime(audio.currentTime);
  });

  audio.addEventListener("durationchange", () => {
    durationEl.textContent = formatTime(audio.duration);
  });

  // Volume
  volumeBar.addEventListener("input", () => {
    audio.volume = Number(volumeBar.value) / 100;
    volumeBar.style.setProperty("--progress", `${volumeBar.value}%`);
  });
  // Bootstrap
  voiceJoin.addEventListener("click", () => voice?.join());
  voiceMute.addEventListener("click", () => voice?.toggleMute());
  voicePlay.addEventListener("click", () => voice?.resumePlayback());
  voiceLeave.addEventListener("click", () => voice?.leave());
  setupChat();
  setupLogin();
}

all();
