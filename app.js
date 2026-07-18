/* ==========================================================================
   Winamp Mac Edition - Application Logic
   ========================================================================== */

// Global State
const state = {
  audioContext: null,
  audioElement: null,
  sourceNode: null,
  stereoPanner: null,
  preampGain: null,
  eqFilters: [],
  analyserNode: null,
  volumeGain: null,
  menusOpen: false,
  
  // Playlist tracks
  playlist: [],
  currentTrackIndex: 0,
  isPlaying: false,
  isRepeat: false,
  isShuffle: false,
  timeElapsedMode: true, // true = Elapsed, false = Remaining
  
  // Custom synth state
  synthActive: false,
  synthIntervalId: null,
  synthNextNoteTime: 0,
  synthCurrentStep: 0,
  synthTempo: 120, // BPM
  
  // Visualizer settings
  visualizerMode: 'SPECTRUM', // 'SPECTRUM', 'OSCILLOSCOPE', 'ORBIT', 'NEON'
  visualizerModes: ['SPECTRUM', 'OSCILLOSCOPE', 'ORBIT', 'NEON'],
  visualizerAnimationId: null,
  peaks: [], // For spectrum falling peaks
  
  // Window Manager zIndex tracker
  maxZIndex: 100
};

// Default playlist tracks (Creative Commons / Royalty Free music from freemusicarchive.org or archive.org)
const demoTracks = [
  {
    title: "Lofi Study Hip Hop (Beat)",
    url: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
    duration: 372,
    durationStr: "06:12",
    kbps: "320",
    khz: "44.1"
  },
  {
    title: "Chill Acoustic Melody",
    url: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3",
    duration: 423,
    durationStr: "07:03",
    kbps: "256",
    khz: "44.1"
  },
  {
    title: "Retro Synth-Wave Jam",
    url: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3",
    duration: 302,
    durationStr: "05:02",
    kbps: "320",
    khz: "48.0"
  }
];

// EQ Presets Definition
const eqPresets = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  classical: [5, 4, 3, 2.5, -2, -2, -1.5, 2, 4, 4.5],
  club: [0, 0, 1.5, 3, 3, 2, 1.5, 0, 0, 0],
  dance: [5.5, 7, 5.5, 0, 1.5, 4, 5.5, 5.5, 0, 0],
  "full-bass": [6, 6.5, 6, 4.5, 1.5, -3, -5, -6, -6.5, -6.5],
  laptop: [3, 5, -2, -4.5, -3.5, 1, 3.5, 5.5, 7, 7.5],
  party: [4.5, 4.5, 0, 0, 0, 0, 0, 0, 4.5, 4.5],
  pop: [-2, -1.5, 1.5, 3.5, 4.5, 3, -1.5, -2, -2, -2],
  rock: [5, 3.5, -3.5, -5.5, -2, 2.5, 5.5, 7, 7, 7],
  soft: [3, 1.5, 0, -1.5, -1.5, 1.5, 4, 5, 5.5, 6],
  techno: [5.5, 5, 3.5, 0, -3.5, 4, 5.5, 5.5, 5, 4.5],
  vocal: [-4.5, -6, -6, -2, 3, 3.5, 3.5, 2, -1.5, -4.5]
};

// Frequency Bands for the 10-Band EQ
const eqBands = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];

/* ==========================================================================
   Initialization
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  initSystemTime();
  initAudioElement();
  setupUIEventListeners();
  loadPlaylist(demoTracks);
  initWindowManager();
  initVisualizer();
  resetWindowPositions(); // Neatly align and snap windows on startup
});

// Update the Clock in the macOS Menu Bar
function initSystemTime() {
  const timeEl = document.getElementById('system-time');
  const updateClock = () => {
    const now = new Date();
    let hours = now.getHours();
    let minutes = now.getMinutes();
    minutes = minutes < 10 ? '0' + minutes : minutes;
    timeEl.textContent = `${hours}:${minutes}`;
  };
  updateClock();
  setInterval(updateClock, 30000);
}

// Set up the hidden audio element
function initAudioElement() {
  const audio = document.createElement('audio');
  audio.crossOrigin = "anonymous";
  audio.id = "winamp-core-audio";
  document.body.appendChild(audio);
  state.audioElement = audio;

  // Bind HTML5 audio events
  audio.addEventListener('timeupdate', updatePlaybackProgress);
  audio.addEventListener('durationchange', updateDuration);
  audio.addEventListener('ended', onTrackEnded);
  audio.addEventListener('error', (e) => {
    console.error("Audio playback error:", e);
    // If track fails to load (CORS/offline), show info in track scroller
    document.getElementById('song-title').textContent = "CORS / Offline Load Error: Playing Synth Jam Fallback...";
    startSynthJam();
  });
}

// Lazy initialization of Web Audio API graph
function initWebAudio() {
  if (state.audioContext) return;

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  state.audioContext = new AudioContextClass();
  
  // Keep HTML5 audio element volume at 1.0; we will manage output volume using our Web Audio gain node
  // so that the AnalyserNode receives full audio amplitude regardless of listening volume.
  state.audioElement.volume = 1.0;
  
  // Source
  state.sourceNode = state.audioContext.createMediaElementSource(state.audioElement);
  
  // Balance Node
  state.stereoPanner = state.audioContext.createStereoPanner();
  
  // Preamp Node
  state.preampGain = state.audioContext.createGain();
  state.preampGain.gain.value = 1.0;

  // Connection chain
  let lastNode = state.sourceNode;
  
  // Pan
  lastNode.connect(state.stereoPanner);
  lastNode = state.stereoPanner;
  
  // Preamp
  lastNode.connect(state.preampGain);
  lastNode = state.preampGain;

  // EQ Biquad Peaking Filters
  state.eqFilters = [];
  eqBands.forEach((freq) => {
    const filter = state.audioContext.createBiquadFilter();
    filter.type = "peaking";
    filter.frequency.value = freq;
    filter.Q.value = 1.0;
    filter.gain.value = 0; // Flat initially
    
    lastNode.connect(filter);
    lastNode = filter;
    state.eqFilters.push(filter);
  });

  // Analyser Node
  state.analyserNode = state.audioContext.createAnalyser();
  state.analyserNode.fftSize = 256;
  
  lastNode.connect(state.analyserNode);
  lastNode = state.analyserNode;
  
  // Volume Gain Node (positioned AFTER the AnalyserNode so visualizer is volume-independent)
  state.volumeGain = state.audioContext.createGain();
  const volSlider = document.getElementById('volume-slider');
  state.volumeGain.gain.value = volSlider ? parseFloat(volSlider.value) : 0.7;
  
  lastNode.connect(state.volumeGain);
  state.volumeGain.connect(state.audioContext.destination);

  // Sync EQ UI Sliders with current filter gains
  syncEQSliders();
  // Sync Balance UI Slider with current balance node
  syncBalanceNode();
}

/* ==========================================================================
   Window Manager Logic (Drag, Snap, Minimize)
   ========================================================================== */

function initWindowManager() {
  const workspace = document.getElementById('workspace');
  const windows = document.querySelectorAll('.window');
  
  windows.forEach(win => {
    const header = win.querySelector('.window-header');
    const dragHandle = win.querySelector('.window-drag-handle');
    
    // Focus window on click
    win.addEventListener('mousedown', () => {
      focusWindow(win);
    });

    // Minimized double-click handler
    header.addEventListener('dblclick', (e) => {
      // Do not minimize if clicking close/minimize traffic lights
      if (e.target.closest('.mac-buttons')) return;
      win.classList.toggle('minimized');
    });

    // Close button (red dot)
    const closeBtn = win.querySelector('.mac-btn.close');
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      win.classList.remove('active-window');
      win.style.display = 'none';
      
      // Update menu bar dropdown checkmarks
      const windowId = win.id;
      const menuLink = document.querySelector(`#windows-dropdown a[data-window="${windowId}"]`);
      if (menuLink) menuLink.classList.remove('active');
    });

    // Minimize button (yellow dot)
    const minimizeBtn = win.querySelector('.mac-btn.minimize');
    minimizeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      win.classList.toggle('minimized');
    });

    // Expand button (green dot)
    const expandBtn = win.querySelector('.mac-btn.expand');
    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      win.classList.toggle('minimized');
    });

    // Drag-and-snap logic
    let isDragging = false;
    let startX, startY;
    let startLeft, startTop;

    dragHandle.addEventListener('mousedown', (e) => {
      if (window.innerWidth <= 768) return;
      if (win.classList.contains('minimized') && e.target.closest('.mac-buttons')) return;
      
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startLeft = parseInt(win.style.left) || 0;
      startTop = parseInt(win.style.top) || 0;
      focusWindow(win);
      
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      
      e.preventDefault();
    });

    function onMouseMove(e) {
      if (!isDragging) return;
      
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      
      let newLeft = startLeft + dx;
      let newTop = startTop + dy;
      
      // Snapping parameters
      const SNAP_DIST = 15;
      const menuHeight = 25;
      const screenWidth = workspace.clientWidth;
      const screenHeight = workspace.clientHeight;
      
      const winWidth = win.offsetWidth;
      const winHeight = win.offsetHeight;

      // Snap to screen edges
      // Left edge
      if (Math.abs(newLeft) < SNAP_DIST) {
        newLeft = 0;
      }
      // Top edge (Menu bar boundary)
      if (Math.abs(newTop - menuHeight) < SNAP_DIST) {
        newTop = menuHeight;
      }
      // Right edge
      if (Math.abs(newLeft + winWidth - screenWidth) < SNAP_DIST) {
        newLeft = screenWidth - winWidth;
      }
      // Bottom edge
      if (Math.abs(newTop + winHeight - (screenHeight + menuHeight)) < SNAP_DIST) {
        newTop = screenHeight + menuHeight - winHeight;
      }

      // Snap to other windows
      windows.forEach(otherWin => {
        if (otherWin === win || !otherWin.classList.contains('active-window') || otherWin.style.display === 'none') return;
        
        const otherLeft = parseInt(otherWin.style.left) || 0;
        const otherTop = parseInt(otherWin.style.top) || 0;
        const otherWidth = otherWin.offsetWidth;
        const otherHeight = otherWin.offsetHeight;

        // Snapping horizontally (Align left edge of dragged to right edge of other, etc.)
        // Dragged Left -> Other Right
        if (Math.abs(newLeft - (otherLeft + otherWidth)) < SNAP_DIST && newTop + winHeight > otherTop && newTop < otherTop + otherHeight) {
          newLeft = otherLeft + otherWidth;
        }
        // Dragged Right -> Other Left
        if (Math.abs((newLeft + winWidth) - otherLeft) < SNAP_DIST && newTop + winHeight > otherTop && newTop < otherTop + otherHeight) {
          newLeft = otherLeft - winWidth;
        }
        // Aligning left edges
        if (Math.abs(newLeft - otherLeft) < SNAP_DIST && newTop + winHeight > otherTop && newTop < otherTop + otherHeight) {
          newLeft = otherLeft;
        }

        // Snapping vertically
        // Dragged Top -> Other Bottom
        if (Math.abs(newTop - (otherTop + otherHeight)) < SNAP_DIST && newLeft + winWidth > otherLeft && newLeft < otherLeft + otherWidth) {
          newTop = otherTop + otherHeight;
        }
        // Dragged Bottom -> Other Top
        if (Math.abs((newTop + winHeight) - otherTop) < SNAP_DIST && newLeft + winWidth > otherLeft && newLeft < otherLeft + otherWidth) {
          newTop = otherTop - winHeight;
        }
        // Aligning top edges
        if (Math.abs(newTop - otherTop) < SNAP_DIST && newLeft + winWidth > otherLeft && newLeft < otherLeft + otherWidth) {
          newTop = otherTop;
        }
      });
      
      // Boundary checks (Keep partially inside window at least)
      newLeft = Math.max(-winWidth + 50, Math.min(newLeft, screenWidth - 50));
      newTop = Math.max(menuHeight, Math.min(newTop, screenHeight + menuHeight - 30));

      win.style.left = newLeft + 'px';
      win.style.top = newTop + 'px';
    }

    function onMouseUp() {
      isDragging = false;
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }
  });
}

// Bring active window to the front
function focusWindow(win) {
  if (win.style.zIndex === String(state.maxZIndex)) return;
  state.maxZIndex += 1;
  win.style.zIndex = state.maxZIndex;
  
  document.querySelectorAll('.window').forEach(w => {
    w.classList.remove('active-window');
  });
  win.classList.add('active-window');
  win.style.display = 'flex'; // Ensure visible
}

// Reset Window Positions to initial design grid
function resetWindowPositions() {
  const player = document.getElementById('player-window');
  const eq = document.getElementById('eq-window');
  const playlist = document.getElementById('playlist-window');

  if (window.innerWidth <= 768) {
    showMobileTab('player-window');
    return;
  }

  player.style.top = '80px';
  player.style.left = '95px';
  player.style.display = 'flex';
  player.classList.add('active-window');
  document.querySelector(`#windows-dropdown a[data-window="player-window"]`).classList.add('active');

  eq.style.top = '340px';
  eq.style.left = '95px';
  eq.style.display = 'flex';
  eq.classList.add('active-window');
  document.querySelector(`#windows-dropdown a[data-window="eq-window"]`).classList.add('active');

  playlist.style.top = '80px';
  playlist.style.left = '435px';
  playlist.style.display = 'flex';
  playlist.classList.add('active-window');
  document.querySelector(`#windows-dropdown a[data-window="playlist-window"]`).classList.add('active');
  
  focusWindow(player);
}

// Helper to switch full-screen tabs on mobile viewports
function showMobileTab(windowId) {
  const windows = document.querySelectorAll('.window');
  windows.forEach(win => {
    if (win.id === windowId) {
      win.classList.add('active-window');
      win.style.display = 'flex';
    } else {
      win.classList.remove('active-window');
      win.style.display = 'none';
    }
  });
  
  // Update mobile tab buttons
  document.querySelectorAll('.mobile-tab-btn').forEach(btn => {
    if (btn.getAttribute('data-window') === windowId) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // Sync menu bar checkmarks
  document.querySelectorAll('.dropdown-content a[data-window]').forEach(link => {
    const linkWindowId = link.getAttribute('data-window');
    if (linkWindowId === windowId) {
      link.classList.add('active');
    } else {
      link.classList.remove('active');
    }
  });
}

/* ==========================================================================
   UI Event Bindings & Event Handlers
   ========================================================================== */

function setupUIEventListeners() {
  // macOS style click-to-toggle dropdown menus
  const dropdowns = document.querySelectorAll('.menu-item.dropdown');
  dropdowns.forEach(dropdown => {
    const title = dropdown.querySelector('.menu-title');
    title.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = dropdown.classList.contains('open');
      dropdowns.forEach(d => d.classList.remove('open'));
      if (!isOpen) {
        dropdown.classList.add('open');
        state.menusOpen = true;
      } else {
        state.menusOpen = false;
      }
    });
    
    dropdown.addEventListener('mouseenter', () => {
      if (state.menusOpen) {
        dropdowns.forEach(d => d.classList.remove('open'));
        dropdown.classList.add('open');
      }
    });
  });

  window.addEventListener('click', () => {
    dropdowns.forEach(d => d.classList.remove('open'));
    state.menusOpen = false;
  });
  
  // 1. Dropdown menus behavior
  document.querySelectorAll('.dropdown-content a[data-skin]').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const skinName = e.target.getAttribute('data-skin');
      
      // Update checkmarks
      document.querySelectorAll('.dropdown-content a[data-skin]').forEach(l => l.classList.remove('active'));
      e.target.classList.add('active');
      
      // Update body skin class
      const desktop = document.getElementById('desktop');
      desktop.className = ''; // Reset
      if (skinName !== 'macos-dark') {
        desktop.classList.add('skin-' + skinName);
      }
    });
  });

  // Windows Menu selection
  document.querySelectorAll('.dropdown-content a[data-window]').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const windowId = e.target.getAttribute('data-window');
      const win = document.getElementById(windowId);
      
      if (window.innerWidth <= 768) {
        showMobileTab(windowId);
        return;
      }
      
      if (e.target.classList.contains('active')) {
        e.target.classList.remove('active');
        win.classList.remove('active-window');
        win.style.display = 'none';
      } else {
        e.target.classList.add('active');
        win.style.display = 'flex';
        focusWindow(win);
      }
    });
  });

  // Menu Options: About, Reset Layout, Quit
  document.getElementById('menu-about').addEventListener('click', openAboutBox);
  document.getElementById('about-trigger').addEventListener('click', openAboutBox);
  document.getElementById('menu-reset-windows').addEventListener('click', resetWindowPositions);
  document.getElementById('menu-close-app').addEventListener('click', () => {
    if (confirm("Are you sure you want to quit Winamp?")) {
      document.getElementById('desktop').innerHTML = `
        <div style="color: #aeaeae; text-align: center; margin-top: 20%; font-family: -apple-system, BlinkMacSystemFont;">
          <h2>Winamp was closed.</h2>
          <p>Reload the browser window to start again.</p>
        </div>`;
    }
  });

  // 2. Playback buttons
  document.getElementById('btn-play').addEventListener('click', playTrack);
  document.getElementById('btn-pause').addEventListener('click', pauseTrack);
  document.getElementById('btn-stop').addEventListener('click', stopTrack);
  document.getElementById('btn-prev').addEventListener('click', prevTrack);
  document.getElementById('btn-next').addEventListener('click', nextTrack);
  
  // Eject loads files
  document.getElementById('btn-eject').addEventListener('click', () => {
    document.getElementById('file-input-elements').click();
  });

  // Double click PL / EQ buttons to toggle window visibility
  document.getElementById('btn-eq-toggle').addEventListener('click', (e) => {
    if (window.innerWidth <= 768) {
      showMobileTab('eq-window');
      return;
    }
    e.target.classList.toggle('active');
    const eqWin = document.getElementById('eq-window');
    const dropdownLink = document.querySelector(`#windows-dropdown a[data-window="eq-window"]`);
    if (eqWin.style.display === 'none') {
      eqWin.style.display = 'flex';
      dropdownLink.classList.add('active');
      focusWindow(eqWin);
    } else {
      eqWin.style.display = 'none';
      dropdownLink.classList.remove('active');
    }
  });

  document.getElementById('btn-pl-toggle').addEventListener('click', (e) => {
    if (window.innerWidth <= 768) {
      showMobileTab('playlist-window');
      return;
    }
    e.target.classList.toggle('active');
    const plWin = document.getElementById('playlist-window');
    const dropdownLink = document.querySelector(`#windows-dropdown a[data-window="playlist-window"]`);
    if (plWin.style.display === 'none') {
      plWin.style.display = 'flex';
      dropdownLink.classList.add('active');
      focusWindow(plWin);
    } else {
      plWin.style.display = 'none';
      dropdownLink.classList.remove('active');
    }
  });

  // Options toggles (Shuffle / Repeat)
  document.getElementById('toggle-shuffle').addEventListener('click', (e) => {
    state.isShuffle = !state.isShuffle;
    e.currentTarget.classList.toggle('active', state.isShuffle);
  });

  document.getElementById('toggle-repeat').addEventListener('click', (e) => {
    state.isRepeat = !state.isRepeat;
    e.currentTarget.classList.toggle('active', state.isRepeat);
  });

  // Seek Slider
  const seekSlider = document.getElementById('seek-slider');
  seekSlider.addEventListener('input', () => {
    if (!state.audioElement.duration) return;
    const seekTime = (seekSlider.value / 100) * state.audioElement.duration;
    state.audioElement.currentTime = seekTime;
  });

  // Volume Slider
  const volSlider = document.getElementById('volume-slider');
  volSlider.addEventListener('input', () => {
    const vol = parseFloat(volSlider.value);
    if (state.volumeGain) {
      state.volumeGain.gain.value = vol;
    } else {
      state.audioElement.volume = vol; // fallback
    }
  });

  // Auto EQ Switch
  document.getElementById('btn-eq-auto').addEventListener('click', (e) => {
    e.target.classList.toggle('active');
    if (e.target.classList.contains('active')) {
      applyAutoEQ();
    }
  });

  // Balance Slider
  const balSlider = document.getElementById('balance-slider');
  balSlider.addEventListener('input', () => {
    if (state.stereoPanner) {
      state.stereoPanner.pan.value = balSlider.value;
    }
  });

  // Time Mode Toggle
  document.getElementById('time-mode-toggle').addEventListener('click', () => {
    state.timeElapsedMode = !state.timeElapsedMode;
    document.getElementById('time-mode-toggle').textContent = state.timeElapsedMode ? "ELAPSED" : "REMAINING";
    updatePlaybackProgress();
  });

  // Visualizer selector trigger
  document.getElementById('vis-style-selector').addEventListener('click', toggleVisualizerMode);

  // Equalizer presets select
  document.getElementById('eq-presets-select').addEventListener('change', (e) => {
    applyEQPreset(e.target.value);
  });

  // Preamp slider
  document.getElementById('slider-preamp').addEventListener('input', (e) => {
    const dbValue = parseFloat(e.target.value);
    document.getElementById('preamp-db').textContent = (dbValue > 0 ? '+' : '') + dbValue + 'dB';
    if (state.preampGain) {
      // Gain ratio = 10^(db/20)
      state.preampGain.gain.value = Math.pow(10, dbValue / 20);
    }
  });

  // Band sliders (0 to 9)
  document.querySelectorAll('.band-slider').forEach(slider => {
    slider.addEventListener('input', (e) => {
      const idx = parseInt(e.target.getAttribute('data-band'));
      const dbValue = parseFloat(e.target.value);
      document.getElementById(`eq-db-${idx}`).textContent = (dbValue > 0 ? '+' : '') + dbValue + 'dB';
      
      initWebAudio();
      if (state.eqFilters[idx]) {
        state.eqFilters[idx].gain.value = dbValue;
      }
    });
  });

  // Equalizer ON/AUTO toggles
  document.getElementById('btn-eq-on').addEventListener('click', (e) => {
    e.target.classList.toggle('active');
    const active = e.target.classList.contains('active');
    
    initWebAudio();
    state.eqFilters.forEach((filter, idx) => {
      if (active) {
        const sliderVal = parseFloat(document.querySelector(`.band-slider[data-band="${idx}"]`).value);
        filter.gain.value = sliderVal;
      } else {
        filter.gain.value = 0; // Flat when EQ off
      }
    });
  });

  // Playlist Actions: Add Files, Remove selected, Clear, Shuffle
  document.getElementById('btn-add-files').addEventListener('click', () => {
    document.getElementById('file-input-elements').click();
  });

  document.getElementById('file-input-elements').addEventListener('change', (e) => {
    handleFileSelection(e.target.files);
  });

  document.getElementById('btn-remove-files').addEventListener('click', removeSelectedTrack);
  document.getElementById('btn-clear-playlist').addEventListener('click', clearPlaylist);
  document.getElementById('btn-shuffle-playlist').addEventListener('click', shufflePlaylist);

  // Playlist search input
  const searchInput = document.getElementById('playlist-search');
  searchInput.addEventListener('input', filterPlaylistItems);
  document.getElementById('btn-clear-search').addEventListener('click', () => {
    searchInput.value = '';
    filterPlaylistItems();
  });

  // Dialog OK button click
  document.getElementById('btn-about-close').addEventListener('click', () => {
    document.getElementById('about-dialog').close();
  });
  document.getElementById('close-about-dialog').addEventListener('click', () => {
    document.getElementById('about-dialog').close();
  });

  // Drag and drop audio files onto the Playlist window
  const playlistWin = document.getElementById('playlist-window');
  playlistWin.addEventListener('dragover', (e) => {
    e.preventDefault();
    playlistWin.style.borderColor = 'var(--accent)';
  });

  playlistWin.addEventListener('dragleave', () => {
    playlistWin.style.borderColor = 'var(--win-border)';
  });

  playlistWin.addEventListener('drop', (e) => {
    e.preventDefault();
    playlistWin.style.borderColor = 'var(--win-border)';
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelection(e.dataTransfer.files);
    }
  });

  // Synth trigger
  document.getElementById('synth-trigger').addEventListener('click', () => {
    if (state.synthActive) {
      stopSynthJam();
    } else {
      startSynthJam();
    }
  });

  // Mobile bottom tab bar switching
  document.querySelectorAll('.mobile-tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const windowId = e.currentTarget.getAttribute('data-window');
      showMobileTab(windowId);
    });
  });
}

// Dialog open helpers
function openAboutBox() {
  const dialog = document.getElementById('about-dialog');
  dialog.showModal();
}

// Automatically apply EQ presets based on track title keywords
function applyAutoEQ() {
  if (state.playlist.length === 0) return;
  const track = state.playlist[state.currentTrackIndex];
  const title = track.title.toLowerCase();
  
  let preset = 'flat';
  if (title.includes('study') || title.includes('hip hop') || title.includes('beat')) {
    preset = 'full-bass';
  } else if (title.includes('acoustic') || title.includes('chill') || title.includes('melody')) {
    preset = 'vocal';
  } else if (title.includes('synth') || title.includes('retro')) {
    preset = 'techno';
  }
  
  const select = document.getElementById('eq-presets-select');
  if (select) {
    select.value = preset;
  }
  applyEQPreset(preset);
}

/* ==========================================================================
   Audio Engine Controller
   ========================================================================== */

// Load track array
function loadPlaylist(tracks) {
  state.playlist = [...tracks];
  state.currentTrackIndex = 0;
  renderPlaylistUI();
  updateQueueStats();
  if (state.playlist.length > 0) {
    selectTrack(0);
  }
}

// Render queue list in DOM
function renderPlaylistUI() {
  const list = document.getElementById('playlist-items');
  list.innerHTML = '';
  
  state.playlist.forEach((track, index) => {
    const li = document.createElement('li');
    li.className = 'playlist-item';
    if (index === state.currentTrackIndex) {
      li.classList.add('active');
    }
    
    li.innerHTML = `
      <div class="playlist-item-left">
        <span class="playlist-item-num">${index + 1}.</span>
        <span class="playlist-item-title">${track.title}</span>
      </div>
      <span class="playlist-item-dur">${track.durationStr || "0:00"}</span>
    `;
    
    li.addEventListener('click', () => {
      selectTrack(index);
      if (window.innerWidth <= 768 || 'ontouchstart' in window) {
        playTrack();
      }
    });
    
    li.addEventListener('dblclick', () => {
      selectTrack(index);
      playTrack();
    });
    
    list.appendChild(li);
  });
}

// Select track in state and highlight UI
function selectTrack(index) {
  if (index < 0 || index >= state.playlist.length) return;
  state.currentTrackIndex = index;
  
  // Highlight active
  const items = document.querySelectorAll('.playlist-item');
  items.forEach((item, idx) => {
    item.classList.toggle('active', idx === index);
  });
  
  const track = state.playlist[index];
  
  // Load track info in display
  document.getElementById('song-title').textContent = `${index + 1}. ${track.title}`;
  document.getElementById('time-display').textContent = "00:00";
  document.getElementById('seek-slider').value = 0;
  
  // Auto EQ check
  if (document.getElementById('btn-eq-auto').classList.contains('active')) {
    applyAutoEQ();
  }
  
  // Badges update
  document.getElementById('badge-kbps').textContent = (track.kbps || "320") + "kbps";
  document.getElementById('badge-khz').textContent = (track.khz || "44.1") + "kHz";
  
  // Set source of audio
  if (!state.synthActive) {
    state.audioElement.src = track.url;
  }
}

// Play current track
function playTrack() {
  if (state.playlist.length === 0 && !state.synthActive) {
    document.getElementById('song-title').textContent = "Playlist is empty";
    return;
  }
  
  initWebAudio();
  if (state.audioContext && state.audioContext.state === 'suspended') {
    state.audioContext.resume();
  }
  
  // If in Synth Jam mode, handle differently
  if (state.synthActive) {
    // Just resume audio clock sequencer
    return;
  }

  // Regular audio
  state.audioElement.play()
    .then(() => {
      state.isPlaying = true;
      document.getElementById('btn-play').classList.add('active');
      document.getElementById('btn-pause').classList.remove('active');
    })
    .catch(err => {
      console.warn("Play blocked or failed:", err);
      // fallback synth jam trigger
      document.getElementById('song-title').textContent = "Playback issue. Starting Synth Jam Fallback...";
      startSynthJam();
    });
}

// Pause playback
function pauseTrack() {
  if (state.synthActive) {
    // Just mute oscillators or pause note generation
    return;
  }
  
  state.audioElement.pause();
  state.isPlaying = false;
  document.getElementById('btn-play').classList.remove('active');
  document.getElementById('btn-pause').classList.add('active');
}

// Stop playback
function stopTrack() {
  if (state.synthActive) {
    stopSynthJam();
    return;
  }
  
  state.audioElement.pause();
  state.audioElement.currentTime = 0;
  state.isPlaying = false;
  document.getElementById('btn-play').classList.remove('active');
  document.getElementById('btn-pause').classList.remove('active');
  document.getElementById('seek-slider').value = 0;
  document.getElementById('time-display').textContent = "00:00";
}

// Skip forward
function nextTrack() {
  if (state.playlist.length === 0) return;
  
  let nextIdx = state.currentTrackIndex;
  if (state.isShuffle) {
    nextIdx = Math.floor(Math.random() * state.playlist.length);
  } else {
    nextIdx = (state.currentTrackIndex + 1) % state.playlist.length;
  }
  
  selectTrack(nextIdx);
  if (state.isPlaying) {
    playTrack();
  }
}

// Skip backward
function prevTrack() {
  if (state.playlist.length === 0) return;
  
  let prevIdx = state.currentTrackIndex;
  if (state.isShuffle) {
    prevIdx = Math.floor(Math.random() * state.playlist.length);
  } else {
    prevIdx = state.currentTrackIndex - 1;
    if (prevIdx < 0) prevIdx = state.playlist.length - 1;
  }
  
  selectTrack(prevIdx);
  if (state.isPlaying) {
    playTrack();
  }
}

// Track end trigger
function onTrackEnded() {
  if (state.isRepeat) {
    state.audioElement.currentTime = 0;
    playTrack();
  } else {
    nextTrack();
  }
}

// Update elapsed/remaining display and seek bar
function updatePlaybackProgress() {
  const current = state.audioElement.currentTime;
  const duration = state.audioElement.duration || 0;
  const seekSlider = document.getElementById('seek-slider');
  
  if (duration > 0) {
    seekSlider.value = (current / duration) * 100;
  }
  
  const displayTime = state.timeElapsedMode ? current : (duration - current);
  document.getElementById('time-display').textContent = formatSeconds(displayTime);
}

// Update total track time badge
function updateDuration() {
  updateQueueStats();
}

// Sync Equalizer sliders with filter nodes
function syncEQSliders() {
  state.eqFilters.forEach((filter, idx) => {
    const slider = document.querySelector(`.band-slider[data-band="${idx}"]`);
    if (slider) {
      filter.gain.value = parseFloat(slider.value);
    }
  });
  
  const preampSlider = document.getElementById('slider-preamp');
  if (preampSlider && state.preampGain) {
    state.preampGain.gain.value = Math.pow(10, parseFloat(preampSlider.value) / 20);
  }
}

// Sync Balance Node
function syncBalanceNode() {
  const balSlider = document.getElementById('balance-slider');
  if (balSlider && state.stereoPanner) {
    state.stereoPanner.pan.value = parseFloat(balSlider.value);
  }
}

// Apply pre-configured equalizer presets
function applyEQPreset(presetName) {
  const presetGains = eqPresets[presetName];
  if (!presetGains) return;
  
  initWebAudio();
  
  presetGains.forEach((gainVal, idx) => {
    // Update visual sliders
    const slider = document.querySelector(`.band-slider[data-band="${idx}"]`);
    if (slider) {
      slider.value = gainVal;
    }
    // Update dB label text
    const dbLabel = document.getElementById(`eq-db-${idx}`);
    if (dbLabel) {
      dbLabel.textContent = (gainVal > 0 ? '+' : '') + gainVal + 'dB';
    }
    // Update Web Audio filters
    if (state.eqFilters[idx] && document.getElementById('btn-eq-on').classList.contains('active')) {
      state.eqFilters[idx].gain.value = gainVal;
    }
  });
}

// Format seconds into MM:SS
function formatSeconds(secs) {
  if (isNaN(secs) || secs < 0) return "00:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return (m < 10 ? '0' + m : m) + ":" + (s < 10 ? '0' + s : s);
}

/* ==========================================================================
   Playlist Operations (Add, Remove, Clear, Drag-Drop)
   ========================================================================== */

function handleFileSelection(files) {
  if (!files || files.length === 0) return;
  
  Array.from(files).forEach(file => {
    // Accept if MIME type starts with audio/ OR if it has a common audio file extension (crucial for iOS file selector compatibility)
    const isAudioType = file.type && file.type.startsWith('audio/');
    const isAudioExtension = file.name.match(/\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i);
    if (!isAudioType && !isAudioExtension) return;
    
    const objectURL = URL.createObjectURL(file);
    const fileName = file.name.replace(/\.[^/.]+$/, ""); // Strip extension
    
    // Estimate track details (cannot fully extract duration before loading, set placeholder)
    const newTrack = {
      title: fileName,
      url: objectURL,
      duration: 0,
      durationStr: "--:--",
      kbps: "VBR",
      khz: "44.1"
    };

    // Try loading audio metadata to get real duration
    const tempAudio = new Audio(objectURL);
    tempAudio.addEventListener('loadedmetadata', () => {
      newTrack.duration = Math.round(tempAudio.duration);
      newTrack.durationStr = formatSeconds(tempAudio.duration);
      renderPlaylistUI();
      updateQueueStats();
    });
    tempAudio.load(); // Explicitly trigger load for iOS compatibility
    
    state.playlist.push(newTrack);
  });
  
  renderPlaylistUI();
  updateQueueStats();
  
  // Select first added track if playing list was empty
  if (state.playlist.length === files.length) {
    selectTrack(0);
    if (window.innerWidth <= 768 || 'ontouchstart' in window) {
      playTrack();
    }
  }
  
  // Flash playlist to show success
  const plContainer = document.querySelector('.playlist-list-container');
  plContainer.style.background = 'rgba(255,255,255,0.06)';
  setTimeout(() => {
    plContainer.style.background = 'rgba(0,0,0,0.35)';
  }, 300);
}

// Remove Selected item
function removeSelectedTrack() {
  if (state.playlist.length === 0) return;
  
  state.playlist.splice(state.currentTrackIndex, 1);
  
  // Adjust selection pointer
  if (state.currentTrackIndex >= state.playlist.length) {
    state.currentTrackIndex = Math.max(0, state.playlist.length - 1);
  }
  
  renderPlaylistUI();
  updateQueueStats();
  
  if (state.playlist.length > 0) {
    selectTrack(state.currentTrackIndex);
  } else {
    stopTrack();
    document.getElementById('song-title').textContent = "No tracks in playlist";
  }
}

// Clear Playlist
function clearPlaylist() {
  stopTrack();
  state.playlist = [];
  state.currentTrackIndex = 0;
  renderPlaylistUI();
  updateQueueStats();
  document.getElementById('song-title').textContent = "Playlist cleared";
}

// Shuffle list
function shufflePlaylist() {
  if (state.playlist.length <= 1) return;
  
  // Fisher-Yates shuffle
  for (let i = state.playlist.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.playlist[i], state.playlist[j]] = [state.playlist[j], state.playlist[i]];
  }
  
  state.currentTrackIndex = 0;
  renderPlaylistUI();
  selectTrack(0);
}

// Filter playlist by search input
function filterPlaylistItems() {
  const term = document.getElementById('playlist-search').value.toLowerCase();
  const items = document.querySelectorAll('.playlist-item');
  
  state.playlist.forEach((track, idx) => {
    const domItem = items[idx];
    if (!domItem) return;
    
    if (track.title.toLowerCase().includes(term)) {
      domItem.style.display = 'flex';
    } else {
      domItem.style.display = 'none';
    }
  });
}

// Calculate total tracks & queue time
function updateQueueStats() {
  const durationEl = document.getElementById('playlist-duration');
  const count = state.playlist.length;
  
  let totalSecs = 0;
  state.playlist.forEach(track => {
    totalSecs += track.duration || 0;
  });
  
  durationEl.textContent = `${count} track${count === 1 ? '' : 's'} [${formatSeconds(totalSecs)}]`;
}

/* ==========================================================================
   Procedural Audio Synthesizer (Synth Jam Fallback)
   ========================================================================== */

// Schedule notes lookahead sequencer
function startSynthJam() {
  initWebAudio();
  if (state.audioContext && state.audioContext.state === 'suspended') {
    state.audioContext.resume();
  }

  if (state.synthActive) return;
  state.synthActive = true;
  
  // Update UI and titles
  document.getElementById('synth-trigger').textContent = "Mute Synth Jam";
  document.getElementById('synth-trigger').classList.add('active');
  document.getElementById('song-title').textContent = "● Playing: Built-in Retro Chiptune Sequencer";
  document.getElementById('btn-play').classList.add('active');
  
  // Force time clock display to simulate progress
  state.synthNextNoteTime = state.audioContext.currentTime;
  state.synthCurrentStep = 0;
  
  // Play loop
  state.synthIntervalId = setInterval(scheduler, 25);
}

function stopSynthJam() {
  if (!state.synthActive) return;
  state.synthActive = false;
  
  clearInterval(state.synthIntervalId);
  document.getElementById('synth-trigger').textContent = "Launch Synth Jam";
  document.getElementById('synth-trigger').classList.remove('active');
  document.getElementById('btn-play').classList.remove('active');
  
  selectTrack(state.currentTrackIndex);
}

// Look-ahead scheduling loop
function scheduler() {
  const scheduleAheadTime = 0.1; // schedule 100ms in advance
  while (state.synthNextNoteTime < state.audioContext.currentTime + scheduleAheadTime) {
    scheduleStep(state.synthCurrentStep, state.synthNextNoteTime);
    nextStep();
  }
}

// Increments sequencer steps
function nextStep() {
  const secondsPerBeat = 60.0 / state.synthTempo;
  const stepDuration = secondsPerBeat / 4; // 16th note arpeggiation
  state.synthNextNoteTime += stepDuration;
  state.synthCurrentStep = (state.synthCurrentStep + 1) % 16;
}

// Map frequencies for arpeggiations (C minor chord scale progression)
// Steps 0-7: C minor arpeggio
// Steps 8-15: Bb major arpeggio
function getSynthNoteFrequency(step) {
  const cMinorPentatonic = [
    130.81, // C3
    155.56, // Eb3
    196.00, // G3
    220.00, // A3
    261.63, // C4
    311.13, // Eb4
    392.00, // G4
    523.25  // C5
  ];
  
  const bbMajorPentatonic = [
    116.54, // Bb2
    146.83, // D3
    174.61, // F3
    196.00, // G3
    233.08, // Bb3
    293.66, // D4
    349.23, // F4
    466.16  // Bb4
  ];

  const index = step % 8;
  const isSecondHalf = step >= 8;
  
  return isSecondHalf ? bbMajorPentatonic[index] : cMinorPentatonic[index];
}

// Schedule oscillator notes in Web Audio API Graph
function scheduleStep(step, time) {
  if (!state.audioContext || !state.synthActive) return;
  
  // Custom synth arpeggiator structure
  const osc = state.audioContext.createOscillator();
  const gainEnv = state.audioContext.createGain();
  const filter = state.audioContext.createBiquadFilter();
  
  // Synth routing
  osc.connect(filter);
  filter.connect(gainEnv);
  
  // Route synth output into EQ structure for fun filtering adjustments!
  if (state.stereoPanner) {
    gainEnv.connect(state.stereoPanner);
  } else {
    gainEnv.connect(state.audioContext.destination);
  }

  // Parameters
  osc.type = step % 4 === 0 ? 'sawtooth' : 'triangle';
  const freq = getSynthNoteFrequency(step);
  
  // Modulate frequency based on step index for groove
  osc.frequency.setValueAtTime(freq, time);
  
  // Cool sliding effect on steps
  if (step % 3 === 0) {
    osc.frequency.exponentialRampToValueAtTime(freq * 2, time + 0.08);
  }

  // Filter envelope (making it sound squelchy!)
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(600, time);
  filter.frequency.exponentialRampToValueAtTime(3000, time + 0.02);
  filter.frequency.exponentialRampToValueAtTime(200, time + 0.12);
  filter.Q.setValueAtTime(5, time);

  // Volume preamp envelope (ADSR)
  const masterVolume = parseFloat(document.getElementById('volume-slider').value);
  gainEnv.gain.setValueAtTime(0, time);
  gainEnv.gain.linearRampToValueAtTime(0.12 * masterVolume, time + 0.01); // attack
  gainEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.15); // decay / release
  
  osc.start(time);
  osc.stop(time + 0.18);
  
  // Trigger retro snare beat on steps 4, 12
  if (step === 4 || step === 12) {
    scheduleDrumNoise(time, masterVolume);
  }

  // Update time displays manually in synth jam
  setTimeout(() => {
    if (state.synthActive) {
      document.getElementById('time-display').textContent = formatSeconds(state.audioContext.currentTime);
    }
  }, (time - state.audioContext.currentTime) * 1000);
}

// Generate retro synthesised snare white noise drum
function scheduleDrumNoise(time, masterVolume) {
  // Snare buffer size
  const bufferSize = state.audioContext.sampleRate * 0.1; // 100ms snare
  const buffer = state.audioContext.createBuffer(1, bufferSize, state.audioContext.sampleRate);
  const data = buffer.getChannelData(0);
  
  // Fill buffer with random noise
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  
  const noiseSource = state.audioContext.createBufferSource();
  noiseSource.buffer = buffer;
  
  const noiseFilter = state.audioContext.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.value = 1000;
  
  const noiseEnvelope = state.audioContext.createGain();
  
  noiseSource.connect(noiseFilter);
  noiseFilter.connect(noiseEnvelope);
  
  if (state.stereoPanner) {
    noiseEnvelope.connect(state.stereoPanner);
  } else {
    noiseEnvelope.connect(state.audioContext.destination);
  }
  
  noiseEnvelope.gain.setValueAtTime(0.04 * masterVolume, time);
  noiseEnvelope.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
  
  noiseSource.start(time);
  noiseSource.stop(time + 0.09);
}

/* ==========================================================================
   Visualizer Canvas Graphics Engine
   ========================================================================== */

function initVisualizer() {
  const canvas = document.getElementById('visualizer-canvas');
  const ctx = canvas.getContext('2d');
  
  // Scale resolution to device pixel ratio for ultimate retina sharpness
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);
}

// Toggle visualizer display modes
function toggleVisualizerMode() {
  const label = document.getElementById('vis-style-label');
  const currentIdx = state.visualizerModes.indexOf(state.visualizerMode);
  const nextIdx = (currentIdx + 1) % state.visualizerModes.length;
  
  state.visualizerMode = state.visualizerModes[nextIdx];
  label.textContent = state.visualizerMode;
}

// Global rendering loop drawing visualizer elements at 60fps
function initVisualizer() {
  const canvas = document.getElementById('visualizer-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  
  // Setup peak fall arrays
  state.peaks = Array(32).fill(0);
  
  function draw() {
    state.visualizerAnimationId = requestAnimationFrame(draw);
    
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    
    // Resize buffer if size changes
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    
    ctx.clearRect(0, 0, width, height);

    // If context not initialized or analyzer not ready, draw idle waves
    if (!state.analyserNode) {
      drawIdleWave(ctx, width, height);
      return;
    }

    const bufferLength = state.analyserNode.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    
    if (state.visualizerMode === 'OSCILLOSCOPE') {
      // Time Domain Waveform
      state.analyserNode.getByteTimeDomainData(dataArray);
      drawOscilloscope(ctx, width, height, dataArray, bufferLength);
    } else if (state.visualizerMode === 'SPECTRUM') {
      // Frequency Bars
      state.analyserNode.getByteFrequencyData(dataArray);
      drawSpectrum(ctx, width, height, dataArray, bufferLength);
    } else if (state.visualizerMode === 'ORBIT') {
      // Beat Particles Circle
      state.analyserNode.getByteFrequencyData(dataArray);
      drawOrbitParticles(ctx, width, height, dataArray, bufferLength);
    } else if (state.visualizerMode === 'NEON') {
      // Liquid Neon Curves
      state.analyserNode.getByteTimeDomainData(dataArray);
      drawNeonWaves(ctx, width, height, dataArray, bufferLength);
    }
  }
  
  draw();
}

// Draw static wave when no music is playing
function drawIdleWave(ctx, width, height) {
  ctx.strokeStyle = getVisualizerColor(0.3);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  
  // Draw simple flat line with tiny noise jitter
  for (let x = 0; x < width; x++) {
    const jitter = Math.sin(x * 0.05 + Date.now() * 0.005) * 1.5;
    ctx.lineTo(x, height / 2 + jitter);
  }
  ctx.stroke();
}

// 1. Classic Spectrum Bars Visualizer
function drawSpectrum(ctx, width, height, dataArray, bufferLength) {
  const barCount = 30;
  const barWidth = Math.ceil(width / barCount) - 1.5;
  
  for (let i = 0; i < barCount; i++) {
    // Read frequencies from the lower-mid spectrum (which has higher activity)
    const dataIdx = Math.floor((i / barCount) * (bufferLength * 0.7));
    const val = dataArray[dataIdx] / 255; // Normalize 0 to 1
    
    const barHeight = val * height * 0.95;
    const x = i * (barWidth + 1.5);
    const y = height - barHeight;

    // Classic Winamp Green to Red gradient colors
    const grad = ctx.createLinearGradient(x, height, x, 0);
    grad.addColorStop(0, '#00ff00'); // Green bottom
    grad.addColorStop(0.6, '#ffff00'); // Yellow mid
    grad.addColorStop(1, '#ff3300'); // Red top
    
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, barWidth, barHeight);

    // Falling Peak indicators logic
    const peakSpeed = 0.5; // speed of fall
    const currentPeak = state.peaks[i] || 0;
    
    if (y < currentPeak) {
      state.peaks[i] = y; // Elevate peak instantly
    } else {
      state.peaks[i] = Math.min(height - 1.5, currentPeak + peakSpeed); // Slide down
    }
    
    // Draw red peak line
    ctx.fillStyle = '#ff0033';
    ctx.fillRect(x, state.peaks[i], barWidth, 1.5);
  }
}

// 2. Classic Oscilloscope Glow Waveform
function drawOscilloscope(ctx, width, height, dataArray, bufferLength) {
  ctx.strokeStyle = getVisualizerColor(1);
  ctx.shadowColor = getVisualizerColor(0.8);
  ctx.shadowBlur = 8;
  ctx.lineWidth = 2;
  
  ctx.beginPath();
  const sliceWidth = width / bufferLength;
  let x = 0;
  
  for (let i = 0; i < bufferLength; i++) {
    const v = dataArray[i] / 128.0; // Normalize around 1.0
    const y = (v * height) / 2;
    
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
    
    x += sliceWidth;
  }
  
  ctx.stroke();
  ctx.shadowBlur = 0; // Reset
}

// 3. Orbit Particle Beat Visualizer
let particles = [];
function drawOrbitParticles(ctx, width, height, dataArray, bufferLength) {
  // Get average amplitude (bass beat)
  let sum = 0;
  const bassRange = 12; // first few bands
  for (let i = 0; i < bassRange; i++) {
    sum += dataArray[i];
  }
  const avgBass = sum / bassRange / 255;
  const radius = 12 + avgBass * 14;

  const centerX = width / 2;
  const centerY = height / 2;

  // Draw central pulse circle
  ctx.strokeStyle = getVisualizerColor(0.9);
  ctx.lineWidth = 2;
  ctx.shadowColor = getVisualizerColor(0.6);
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Spawning particles on heavy beats
  if (avgBass > 0.65 && particles.length < 40 && Math.random() > 0.4) {
    const angle = Math.random() * Math.PI * 2;
    particles.push({
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius,
      vx: Math.cos(angle) * (1 + Math.random() * 2),
      vy: Math.sin(angle) * (1 + Math.random() * 2),
      radius: 1 + Math.random() * 2,
      opacity: 1,
      color: getVisualizerColor(0.8)
    });
  }

  // Update and draw particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.opacity -= 0.02; // Fade out
    
    if (p.opacity <= 0 || p.x < 0 || p.x > width || p.y < 0 || p.y > height) {
      particles.splice(i, 1);
      continue;
    }

    ctx.fillStyle = p.color;
    ctx.globalAlpha = p.opacity;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1.0; // Reset
}

// 4. Fluid Liquid Neon curves
function drawNeonWaves(ctx, width, height, dataArray, bufferLength) {
  const time = Date.now() * 0.003;
  
  // Generate multi-colored liquid waves
  const colors = [
    { stroke: '#00f0ff', offset: 0 },
    { stroke: '#ff007f', offset: Math.PI * 0.6 }
  ];

  colors.forEach((waveInfo) => {
    ctx.strokeStyle = waveInfo.stroke;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    
    for (let x = 0; x < width; x++) {
      // Map waveform to bezier curve coordinates
      const dataIdx = Math.floor((x / width) * bufferLength);
      const v = (dataArray[dataIdx] - 128) / 128; // -1 to +1
      
      const waveOffset = Math.sin(x * 0.02 + time + waveInfo.offset) * 8;
      const y = height / 2 + v * (height * 0.4) + waveOffset;
      
      if (x === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  });
}

// Helper to resolve theme color for visualizers
function getVisualizerColor(alpha) {
  const desktop = document.getElementById('desktop');
  if (desktop.classList.contains('skin-classic')) {
    return `rgba(0, 255, 0, ${alpha})`;
  } else if (desktop.classList.contains('skin-cyberpunk')) {
    return `rgba(0, 240, 255, ${alpha})`;
  } else if (desktop.classList.contains('skin-macos-light')) {
    return `rgba(255, 69, 58, ${alpha})`;
  } else if (desktop.classList.contains('skin-pokemon')) {
    return `rgba(255, 222, 0, ${alpha})`;
  } else if (desktop.classList.contains('skin-sweeney')) {
    return `rgba(229, 152, 155, ${alpha})`;
  }
  // default macOS Dark green/blue
  return `rgba(52, 199, 89, ${alpha})`;
}
