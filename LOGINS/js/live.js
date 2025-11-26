import { initializeApp } from "https://www.gstatic.com/firebasejs/11.3.1/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  onValue,
  push,
  onChildAdded,
  remove,
  update,
  off
} from "https://www.gstatic.com/firebasejs/11.3.1/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyAleiwRdJ3OgjmUxWn0q6PL7D5FsA5K-8Q",
  authDomain: "ghost-6b043.firebaseapp.com",
  projectId: "ghost-6b043",
  storageBucket: "ghost-6b043.appspot.com",
  messagingSenderId: "619397245319",
  appId: "1:619397245319:web:02329dd2c9cba7bfb80b22"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

const servers = {
  iceServers: [
    { urls: "stun:fr-turn3.xirsys.com" },
    {
      urls: [
        "turn:fr-turn3.xirsys.com:80?transport=udp",
        "turn:fr-turn3.xirsys.com:3478?transport=udp",
        "turn:fr-turn3.xirsys.com:80?transport=tcp",
        "turn:fr-turn3.xirsys.com:3478?transport=tcp",
        "turns:fr-turn3.xirsys.com:443?transport=tcp",
        "turns:fr-turn3.xirisys.com:5349?transport=tcp"
      ],
      username: "-GjrJNMaKMfk5mvQP-3t-qdr5XynkavbB70ZzBc6kUFhBGyaX5b2TEOnTf0i-ZhEAAAAAGgGzaNnaG9zdHBvc3Q=",
      credential: "2c53bb5a-1f04-11f0-9a3e-0242ac120004"
    }
  ]
};

let localStream;
let remoteStream;
let pc = null;
let currentRoomId = null;
let isRoomCreator = false;
let userParticipantId = null;
const remoteAudio = document.getElementById("remoteAudio");

// Initialize connection
async function initConnection(roomId, isCaller) {
  try {
    window.pc = new RTCPeerConnection(servers);
    pc = window.pc;

    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (localStream.getAudioTracks().length === 0) {
      console.error("No audio track found – mic may be blocked or unavailable");
    }
    localStream.getTracks().forEach(track => pc.addTrack(track, localStream));

    pc.ontrack = (event) => {
      console.log("Remote track received", event.streams[0]);
      remoteStream = event.streams[0];
      remoteAudio.srcObject = remoteStream;
      remoteAudio.autoplay = true;
      remoteAudio.muted = false;
      remoteAudio.play().catch(err => console.warn("Audio play failed:", err));
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        const candidateRef = ref(db, `rooms/${roomId}/candidates/${isCaller ? "caller" : "callee"}`);
        push(candidateRef, event.candidate.toJSON());
      }
    };

    return pc;
  } catch (error) {
    console.error("Connection initialization failed:", error);
    throw error;
  }
}

// Update participants list
function updateParticipantsList(participants) {
  const participantsList = document.getElementById("participantsList");
  participantsList.innerHTML = '';
  
  Object.entries(participants).forEach(([id, data]) => {
    if (id === userParticipantId) return; // Skip self
    
    const participantDiv = document.createElement('div');
    participantDiv.className = 'participant';
    
    participantDiv.innerHTML = `
      <div class="participant-info">
        <span>👤 Participant ${id.slice(0, 5)}</span>
        ${data.muted ? '<span class="muted-status">(muted)</span>' : ''}
      </div>
      <div class="participant-actions">
        <button class="mute-participant-btn" data-id="${id}">
          <img src="${data.muted ? '../img/micro.png' : '../img/micro.png'}" alt="${data.muted ? 'Unmute' : 'Mute'}" width="16">
        </button>
        <button class="kick-participant-btn" data-id="${id}">Kick</button>
      </div>
    `;
    
    participantsList.appendChild(participantDiv);
  });

  // Add event listeners
  document.querySelectorAll('.mute-participant-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const participantId = e.currentTarget.getAttribute('data-id');
      toggleParticipantMute(participantId);
    });
  });

  document.querySelectorAll('.kick-participant-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const participantId = e.currentTarget.getAttribute('data-id');
      kickParticipant(participantId);
    });
  });
}

// Toggle participant mute
function toggleParticipantMute(participantId) {
  const participantRef = ref(db, `rooms/${currentRoomId}/participants/${participantId}`);
  onValue(participantRef, (snapshot) => {
    const data = snapshot.val();
    if (data) {
      update(participantRef, { muted: !data.muted });
    }
  }, { onlyOnce: true });
}

// Kick participant
function kickParticipant(participantId) {
  if (confirm(`Are you sure you want to kick participant ${participantId.slice(0, 5)}?`)) {
    const kickRef = ref(db, `rooms/${currentRoomId}/kicks/${participantId}`);
    set(kickRef, { timestamp: Date.now() });
  }
}

// Cleanup room data
async function cleanupRoom() {
  if (!currentRoomId) return;

  // Remove user from participants
  if (userParticipantId) {
    const participantRef = ref(db, `rooms/${currentRoomId}/participants/${userParticipantId}`);
    await remove(participantRef);
  }

  // If creator, clean up the entire room when last participant leaves
  if (isRoomCreator) {
    const participantsRef = ref(db, `rooms/${currentRoomId}/participants`);
    onValue(participantsRef, (snapshot) => {
      if (!snapshot.exists() || snapshot.size === 0) {
        const roomRef = ref(db, `rooms/${currentRoomId}`);
        remove(roomRef);
      }
    }, { onlyOnce: true });
  }
}

// Create Room
document.getElementById("createRoom").addEventListener('click', async () => {
  const roomIdInput = document.getElementById("roomIdInput");
  const roomId = roomIdInput.value.trim() || "room_" + Date.now();
  currentRoomId = roomId;
  isRoomCreator = true;

  const roomRef = ref(db, `rooms/${roomId}`);
  
  // Check if room exists
  const snapshot = await new Promise(resolve => onValue(roomRef, resolve, { onlyOnce: true }));
  if (snapshot.exists()) {
    alert("Room ID already exists. Please choose a different name.");
    return;
  }

  try {
    await initConnection(roomId, true);
    
    // Add creator to participants as admin
    const participantsRef = ref(db, `rooms/${roomId}/participants`);
    const userRef = push(participantsRef, { 
      joined: Date.now(),
      muted: false,
      isAdmin: true
    });
    userParticipantId = userRef.key;
    
    // Show admin controls
    document.getElementById("adminControls").style.display = "block";
    document.getElementById("roomStatus").textContent = `You are the admin of room: ${roomId}`;

    // Listen for participants
    onValue(participantsRef, (snapshot) => {
      const participants = snapshot.val() || {};
      const count = Object.keys(participants).length;
      
      document.getElementById("participantCount").textContent = `👥 People in room: ${count}`;
      if (isRoomCreator) updateParticipantsList(participants);
    });

    // Create offer
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await set(roomRef, { offer });

    // Listen for answer
    onValue(ref(db, `rooms/${roomId}/answer`), async (snapshot) => {
      if (snapshot.exists()) {
        const answer = snapshot.val();
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
      }
    });

    // Listen for ICE candidates
    onChildAdded(ref(db, `rooms/${roomId}/candidates/callee`), (snapshot) => {
      const candidate = new RTCIceCandidate(snapshot.val());
      pc.addIceCandidate(candidate).catch(e => console.warn("ICE Error:", e));
    });

    alert(`Room created! Share this ID: ${roomId}`);
    roomIdInput.value = roomId;
  } catch (error) {
    console.error("Room creation failed:", error);
    alert("Failed to create room. Please try again.");
    quitRoom();
  }
});

// Join Room
document.getElementById("joinRoom").addEventListener('click', async () => {
  const roomId = document.getElementById("roomIdInput").value.trim();
  if (!roomId) {
    alert("Please enter a room ID");
    return;
  }
  currentRoomId = roomId;

  const roomRef = ref(db, `rooms/${roomId}`);
  const snapshot = await new Promise(resolve => onValue(roomRef, resolve, { onlyOnce: true }));
  
  if (!snapshot.exists()) {
    alert("Room not found.");
    return;
  }

  try {
    const roomData = snapshot.val();
    await initConnection(roomId, false);
    
    // Add user to participants
    const participantsRef = ref(db, `rooms/${roomId}/participants`);
    const userRef = push(participantsRef, { 
      joined: Date.now(),
      muted: false
    });
    userParticipantId = userRef.key;
    
    document.getElementById("roomStatus").textContent = `Joined room: ${roomId}`;

    // Listen for mute commands
    onValue(ref(db, `rooms/${roomId}/participants/${userParticipantId}`), (snapshot) => {
      const userData = snapshot.val();
      if (userData && localStream) {
        localStream.getAudioTracks().forEach(track => {
          track.enabled = !userData.muted;
        });
        updateMuteIcon(userData.muted);
      }
    });

    // Listen for kick
    onValue(ref(db, `rooms/${roomId}/kicks/${userParticipantId}`), (snapshot) => {
      if (snapshot.exists()) {
        alert("You have been kicked from the room by the admin.");
        quitRoom();
      }
    });

    // Listen for participants
    onValue(participantsRef, (snapshot) => {
      const participants = snapshot.val() || {};
      const count = Object.keys(participants).length;
      document.getElementById("participantCount").textContent = `👥 People in room: ${count}`;
    });

    // Set remote description and create answer
    await pc.setRemoteDescription(new RTCSessionDescription(roomData.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await set(ref(db, `rooms/${roomId}/answer`), answer);

    // Listen for ICE candidates
    onChildAdded(ref(db, `rooms/${roomId}/candidates/caller`), (snapshot) => {
      const candidate = new RTCIceCandidate(snapshot.val());
      pc.addIceCandidate(candidate).catch(e => console.warn("ICE Error:", e));
    });

    alert(`Joined room: ${roomId}`);
  } catch (error) {
    console.error("Failed to join room:", error);
    alert("Failed to join room. Please try again.");
    quitRoom();
  }
});

// Quit Room
function quitRoom() {
  try {
    if (pc) {
      pc.close();
      pc = null;
    }
    if (remoteAudio) {
      remoteAudio.srcObject = null;
    }
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      localStream = null;
    }
    
    cleanupRoom();
    
    document.getElementById("adminControls").style.display = "none";
    document.getElementById("roomStatus").textContent = "";
    currentRoomId = null;
    isRoomCreator = false;
    userParticipantId = null;
    
    // Reload to reset state
    setTimeout(() => location.reload(), 500);
  } catch (error) {
    console.error("Error quitting room:", error);
  }
}

document.getElementById("quitRoom").addEventListener('click', quitRoom);

// Mute Toggle
function updateMuteIcon(muted) {
  const muteIcon = document.getElementById("muteIcon");
  muteIcon.src = muted ? "../img/microp.png" : "../img/micro.png";
  muteIcon.alt = muted ? "Unmute" : "Mute";
}

document.getElementById("toggleMute").addEventListener('click', () => {
  if (!localStream || !userParticipantId || !currentRoomId) return;

  const audioTracks = localStream.getAudioTracks();
  if (audioTracks.length === 0) return;

  const isCurrentlyMuted = !audioTracks[0].enabled;
  audioTracks.forEach(track => track.enabled = isCurrentlyMuted);
  
  // Update in database
  const userRef = ref(db, `rooms/${currentRoomId}/participants/${userParticipantId}`);
  update(userRef, { muted: !isCurrentlyMuted });
  
  updateMuteIcon(!isCurrentlyMuted);
});

// Handle page close
window.addEventListener('beforeunload', () => {
  if (currentRoomId) {
    cleanupRoom();
  }
});