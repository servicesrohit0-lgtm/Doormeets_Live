// Notification Sound Utility
// Plays notification sound when new booking request arrives

let audioContext = null;
let notificationSound = null;

// Initialize audio context
const initAudio = () => {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
};

// Create a premium notification sound (Major Chord / Chime)
const createNotificationSound = (type = 'chime') => {
  if (!audioContext) initAudio();

  const primaryGain = audioContext.createGain();
  primaryGain.connect(audioContext.destination);

  const playTone = (freq, type, startTime, duration, vol) => {
    const osc = audioContext.createOscillator();
    const g = audioContext.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    g.gain.setValueAtTime(0, startTime);
    g.gain.linearRampToValueAtTime(vol, startTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.01, startTime + duration);

    osc.connect(g);
    g.connect(primaryGain);

    osc.start(startTime);
    osc.stop(startTime + duration);
  };

  const now = audioContext.currentTime;

  if (type === 'chime') {
    // Richer chime using harmonics (C5, E5, G5)
    playTone(523.25, 'sine', now, 0.6, 0.2); // C5
    playTone(659.25, 'sine', now + 0.05, 0.5, 0.15); // E5
    playTone(783.99, 'sine', now + 0.1, 0.4, 0.1); // G5
  } else if (type === 'beep') {
    playTone(880, 'sine', now, 0.2, 0.2);
  } else if (type === 'ring') {
    // A more urgent "Electronic Ring"
    playTone(660, 'triangle', now, 0.1, 0.15);
    playTone(880, 'triangle', now + 0.1, 0.1, 0.15);
  }

  return primaryGain;
};

// WebAudio only makes sound once the AudioContext is "running", which browsers refuse until a
// user gesture — and can re-suspend later (background tab, device sleep). Every beep built on
// the context then fails silently. This resumes it and reports whether it is really running, so
// callers can fall back to a plain <audio> file instead of playing nothing.
const ensureContextRunning = async () => {
  initAudio();
  if (audioContext.state !== 'running') {
    try { await audioContext.resume(); } catch (e) { /* ignore */ }
  }
  return audioContext.state === 'running';
};

const playFallbackFile = (src = '/notification.mp3') => {
  try {
    const a = new Audio(src);
    a.play().catch(() => {});
    return true;
  } catch (e) {
    return false;
  }
};

// Play notification sound (Premium Chime)
// Play notification sound (Premium Alert)
export const playNotificationSound = async () => {
  try {
    initAudio();

    // Ensure AudioContext is running (fix for 'suspended' state restriction)
    if (!(await ensureContextRunning())) {
      return playFallbackFile('/notification.mp3');
    }

    // Play a sequence of tones for a more distinct alert
    const now = audioContext.currentTime;

    // Main chime (Louder and Clearer C Major 7th)
    const tones = [
      { freq: 523.25, time: 0, dur: 0.8 },   // C5
      { freq: 659.25, time: 0.1, dur: 0.8 }, // E5
      { freq: 783.99, time: 0.2, dur: 0.8 }, // G5
      { freq: 987.77, time: 0.3, dur: 1.0 }  // B5
    ];

    tones.forEach(({ freq, time, dur }) => {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + time);

      // Increased Volume
      gain.gain.setValueAtTime(0, now + time);
      gain.gain.linearRampToValueAtTime(0.4, now + time + 0.05); // Faster attack, louder peak
      gain.gain.exponentialRampToValueAtTime(0.01, now + time + dur);

      osc.connect(gain);
      gain.connect(audioContext.destination);

      osc.start(now + time);
      osc.stop(now + time + dur);
    });

    return true;
  } catch (error) {
    console.error('Error playing notification sound:', error);
    return false;
  }
};

// Play single beep for small interactions
export const playSingleBeep = () => {
  try {
    initAudio();
    createNotificationSound('beep');
    return true;
  } catch (error) {
    console.error('Error playing beep:', error);
    return false;
  }
};

// Play urgent ring for booking alerts
//
// booking-alert.mp3 is only ~15s long, but the alert popup stays up for the whole search window
// (60s, or 5 min for an admin zone broadcast). Native `audio.loop` alone is not reliable on
// mobile browsers / WebViews — the element can end, get paused by the OS (audio focus, screen
// lock, another sound) or have loop ignored, and nothing restarted it, so the ring died after
// the first pass. A watchdog now keeps it ringing until stopAlertRing() is called.
let currentAudio = null; // Global variable to track current playing audio
let ringWatchdog = null;
let ringWanted = false;

const startRingElement = () => {
  const audio = new Audio('/booking-alert.mp3');
  audio.loop = true;
  audio.preload = 'auto';
  currentAudio = audio;

  // Fallback for engines that ignore `loop`: restart as soon as the clip ends.
  audio.onended = () => {
    if (ringWanted && currentAudio === audio) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    }
  };

  const playPromise = audio.play();
  if (playPromise !== undefined) {
    playPromise.catch(e => {
      if (e.name !== 'AbortError' && e.name !== 'NotAllowedError') {
        console.error('Error playing alert file:', e);
      }
    });
  }
  return audio;
};

const clearRingWatchdog = () => {
  if (ringWatchdog) {
    clearInterval(ringWatchdog);
    ringWatchdog = null;
  }
};

export const playAlertRing = (loop = true) => {
  try {
    // Already ringing (and looping) — keep it going without interruption.
    if (currentAudio && !currentAudio.paused && !currentAudio.ended && loop) {
      currentAudio.loop = true;
      ringWanted = true;
      return true;
    }

    clearRingWatchdog();
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio.onended = null;
      currentAudio = null;
    }

    if (!loop) {
      ringWanted = false;
      const audio = new Audio('/booking-alert.mp3');
      currentAudio = audio;
      audio.onended = () => { if (currentAudio === audio) currentAudio = null; };
      audio.play().catch(() => {});
      return true;
    }

    ringWanted = true;
    startRingElement();

    // Watchdog: if the browser/OS paused or ended the clip while an alert is still active,
    // bring it back (same element first, a fresh one if that is rejected).
    ringWatchdog = setInterval(() => {
      if (!ringWanted) { clearRingWatchdog(); return; }
      if (!currentAudio) { startRingElement(); return; }
      if (currentAudio.paused || currentAudio.ended) {
        const stale = currentAudio;
        stale.currentTime = 0;
        stale.play().catch(() => {
          if (currentAudio === stale) {
            stale.onended = null;
            startRingElement();
          }
        });
      }
    }, 1000);

    return true;
  } catch (error) {
    console.error('Error in playAlertRing:', error);
    return false;
  }
};

export const stopAlertRing = () => {
  ringWanted = false;
  clearRingWatchdog();
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio.loop = false;
      currentAudio.onended = null;
    } catch (e) {
      console.warn('Error stopping alert ring:', e);
    }
    currentAudio = null;
  }
};

/**
 * Play urgent admin booking alarm
 * Plays 3 loud descending beeps repeated 3 times.
 * Specifically for when a booking needs manual admin assignment.
 */
export const playAdminBookingAlarm = async () => {
  try {
    if (!(await ensureContextRunning())) {
      return playFallbackFile('/booking-alert.mp3');
    }

    const playBeepSet = (delayMs) => {
      const now = audioContext.currentTime + (delayMs / 1000);
      // Three descending beeps: C6, A5, F5
      const beeps = [
        { freq: 1046.5, start: 0, dur: 0.18 },
        { freq: 880.0, start: 0.22, dur: 0.18 },
        { freq: 698.5, start: 0.44, dur: 0.22 },
      ];
      beeps.forEach(({ freq, start, dur }) => {
        const osc = audioContext.createOscillator();
        const gain = audioContext.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0, now + start);
        gain.gain.linearRampToValueAtTime(0.55, now + start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.01, now + start + dur);
        osc.connect(gain);
        gain.connect(audioContext.destination);
        osc.start(now + start);
        osc.stop(now + start + dur);
      });
    };

    // Play 3 rounds with 700ms gap between each
    playBeepSet(0);
    playBeepSet(800);
    playBeepSet(1600);

    return true;
  } catch (error) {
    console.error('Error playing admin booking alarm:', error);
    return false;
  }
};

/**
 * Play vibrant chime alert when a new vendor registers on the platform.
 * Upbeat 4-note ascending major chord (C5 -> E5 -> G5 -> C6) with dual-chime sequence.
 */
export const playVendorRegistrationSound = async () => {
  try {
    initAudio();
    if (audioContext.state === 'suspended') {
      try { await audioContext.resume(); } catch (e) { /* ignore */ }
    }

    const now = audioContext.currentTime;

    const notes = [
      { freq: 523.25, time: 0, dur: 0.35 },   // C5
      { freq: 659.25, time: 0.12, dur: 0.35 }, // E5
      { freq: 783.99, time: 0.24, dur: 0.45 }, // G5
      { freq: 1046.50, time: 0.36, dur: 0.7 },  // C6
      // Second flourish chime
      { freq: 659.25, time: 0.75, dur: 0.3 },  // E5
      { freq: 1046.50, time: 0.88, dur: 0.8 }  // C6
    ];

    notes.forEach(({ freq, time, dur }) => {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + time);

      gain.gain.setValueAtTime(0, now + time);
      gain.gain.linearRampToValueAtTime(0.45, now + time + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.005, now + time + dur);

      osc.connect(gain);
      gain.connect(audioContext.destination);

      osc.start(now + time);
      osc.stop(now + time + dur);
    });

    return true;
  } catch (error) {
    console.error('Error playing vendor registration sound:', error);
    return false;
  }
};

// Check if sound is enabled in settings
export const isSoundEnabled = (userType = 'vendor') => {
  let storageKey = 'vendorData';
  if (userType === 'user') storageKey = 'userData';
  else if (userType === 'worker') storageKey = 'workerData';
  else if (userType === 'admin') storageKey = 'adminData';

  const dataString = localStorage.getItem(storageKey);
  if (dataString) {
    try {
      const data = JSON.parse(dataString);
      return data.settings?.soundAlerts !== false; // Default true
    } catch (error) {
      return true;
    }
  }
  return true;
};

let sirenInterval = null;
let sirenOscillator = null;
let sirenGain = null;
let sirenTimeout = null;

export const unlockAudioContext = () => {
  try {
    initAudio();
    if (audioContext && audioContext.state === 'suspended') {
      audioContext.resume().then(() => {
        console.log('🔊 AudioContext unlocked successfully:', audioContext.state);
      });
    }
  } catch (e) {
    console.error('Failed to unlock audio context:', e);
  }
};

export const playSirenAlarm = () => {
  try {
    initAudio();
    if (audioContext.state === 'suspended') {
      audioContext.resume();
    }

    // Stop any existing siren first
    stopSirenAlarm();

    sirenOscillator = audioContext.createOscillator();
    sirenGain = audioContext.createGain();

    sirenOscillator.type = 'sawtooth';
    const now = audioContext.currentTime;
    sirenOscillator.frequency.setValueAtTime(600, now);

    sirenOscillator.frequency.linearRampToValueAtTime(1000, now + 0.45);

    sirenOscillator.connect(sirenGain);
    sirenGain.connect(audioContext.destination);

    sirenGain.gain.setValueAtTime(0.25, now);

    sirenOscillator.start(now);

    let goingUp = true;
    sirenInterval = setInterval(() => {
      if (!audioContext || !sirenOscillator) return;
      const t = audioContext.currentTime;
      if (goingUp) {
        sirenOscillator.frequency.linearRampToValueAtTime(500, t + 0.4);
      } else {
        sirenOscillator.frequency.linearRampToValueAtTime(950, t + 0.4);
      }
      goingUp = !goingUp;
    }, 450);

    // Auto stop after 30 seconds
    sirenTimeout = setTimeout(() => {
      stopSirenAlarm();
    }, 30000);

    return true;
  } catch (error) {
    console.error('Error starting siren alarm:', error);
    return false;
  }
};

export const stopSirenAlarm = () => {
  if (sirenTimeout) {
    clearTimeout(sirenTimeout);
    sirenTimeout = null;
  }
  if (sirenInterval) {
    clearInterval(sirenInterval);
    sirenInterval = null;
  }
  if (sirenOscillator) {
    try {
      sirenOscillator.stop();
      sirenOscillator.disconnect();
    } catch (e) { }
    sirenOscillator = null;
  }
  if (sirenGain) {
    try {
      sirenGain.disconnect();
    } catch (e) { }
    sirenGain = null;
  }
};

export default {
  playNotificationSound,
  playVendorRegistrationSound,
  playSingleBeep,
  playAlertRing,
  playAdminBookingAlarm,
  isSoundEnabled,
  playSirenAlarm,
  stopSirenAlarm,
  unlockAudioContext
};
