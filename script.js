const escapeHTML = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const newId = prefix => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

async function generateEncryptedId(username) {
        const encoder = new TextEncoder();
  const data = encoder.encode(username);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return hashHex.substring(0, 12);
}

// JSON Database Service
class JSONDatabaseService {
  constructor() {
    this.db = {
      rooms: {},
      privateRooms: {},
      roomKeys: {},
      roomMembers: {},
      roomPermissions: {},
      bannedUsers: {},
      silencedUsers: {},
      messages: {},
      generalRoom: null
    };
    this.loadFromLocalStorage();
  }
  loadFromLocalStorage() {
    const savedData = localStorage.getItem('secureChatDB');
    if (savedData) {
      try {
        this.db = JSON.parse(savedData);
      } catch (e) {
        console.error('Failed to parse saved data', e);
      }
    }
  }
  saveToLocalStorage() {
    localStorage.setItem('secureChatDB', JSON.stringify(this.db));
  }
  async getItem(storeName, key) {
    return this.db[storeName]?.[key] || null;
  }
  async getAllItems(storeName) {
    return Object.values(this.db[storeName] || {});
  }
  async putItem(storeName, value) {
    if (!this.db[storeName]) {
      this.db[storeName] = {};
    }
    const key = value.id || value.roomId || value.key;
    this.db[storeName][key] = value;
    this.saveToLocalStorage();
    return value;
  }
  async deleteItem(storeName, key) {
    if (this.db[storeName] && this.db[storeName][key]) {
      delete this.db[storeName][key];
    }
    this.saveToLocalStorage();
  }
  async clearStore(storeName) {
    this.db[storeName] = {};
    this.saveToLocalStorage();
  }
}
// WebSocket Service
class WebSocketService {
  constructor(chatApp) {
    this.chatApp = chatApp;
    this.socket = null;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 1000;
    this.pingInterval = 30000;
    this.pingTimer = null;
    this.offlineQueue = [];
    this.isOnline = false;
  }
  connect() {
    console.log('Simulating WebSocket connection...');
    this.updateConnectionStatus('reconnecting');
    setTimeout(() => {
      this.isOnline = true;
      this.reconnectAttempts = 0;
      this.updateConnectionStatus('online');
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.sendPing(), this.pingInterval);
      this.processOfflineQueue();
      this.simulateInitialData();
    }, 1000);
  }
  disconnect() {
    this.isOnline = false;
    if (this.socket) {
      // In a real app: this.socket.close();
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.updateConnectionStatus('offline');
  }
  reconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      this.updateConnectionStatus('reconnecting');
      setTimeout(() => {
        this.connect();
      }, this.reconnectDelay * this.reconnectAttempts);
    } else {
      this.updateConnectionStatus('offline');
      this.chatApp.showNotification('Unable to connect to server. Working offline.', 'error');
    }
  }
  sendPing() {
    if (this.isOnline) {
      this.send({
        type: 'ping',
        timestamp: Date.now()
      });
    }
  }
  send(message) {
    if (this.isOnline) {
      console.log('Sending WebSocket message:', message);
      setTimeout(() => {
        this.chatApp.processIncomingMessage(message);
      }, 100);
    } else {
      if (message.type !== 'message') return;
      this.offlineQueue.push(message);
      this.chatApp.showNotification('Message queued for sending when back online');
    }
  }
  processOfflineQueue() {
    while (this.offlineQueue.length > 0) {
      const message = this.offlineQueue.shift();
      this.send(message);
    }
  }
  updateConnectionStatus(status) {
    const statusElement = document.getElementById('connection-status');
    if (!statusElement) return;
    statusElement.classList.remove('hidden');
    const statusDot = statusElement.querySelector('.connection-status');
    const statusText = statusElement.querySelector('span:last-child');
    statusDot.className = 'connection-status';
    statusDot.classList.add(status);
    switch (status) {
      case 'online':
        statusText.textContent = 'Online';
        break;
      case 'offline':
        statusText.textContent = 'Offline';
        break;
      case 'reconnecting':
        statusText.textContent = 'Reconnecting...';
        break;
    }
  }
  simulateInitialData() {
    setTimeout(() => {
      this.chatApp.processIncomingMessage({
        type: 'roomList',
        rooms: Object.values(this.chatApp.state.rooms)
      });
    }, 500);
    setTimeout(() => {
      this.chatApp.processIncomingMessage({
        type: 'presence',
        users: ['Alice', 'Bob', 'Charlie'],
        action: 'online'
      });
    }, 800);
    if (this.chatApp.state.currentRoom) {
      setTimeout(() => {
        this.chatApp.processIncomingMessage({
          type: 'messageHistory',
          roomId: this.chatApp.state.currentRoom,
          messages: this.chatApp.state.messages[this.chatApp.state.currentRoom] || []
        });
      }, 1000);
    }
  }
}
// Tab Synchronization Service
class TabSyncService {
  constructor(chatApp) {
    this.chatApp = chatApp;
    this.broadcastChannel = null;
    this.sharedWorker = null;
    this.initialize();
  }
  initialize() {
    if ('BroadcastChannel' in window) {
      this.broadcastChannel = new BroadcastChannel('securechat_sync');
      this.broadcastChannel.addEventListener('message', (event) => {
        this.handleSyncMessage(event.data);
      });
    }
  }
  sendSyncMessage(type, data) {
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({ type, data });
    }
  }
  handleSyncMessage(message) {
    if (!message || !message.type) return;
    switch (message.type) {
      case 'roomUpdate':
        this.chatApp.syncRoomUpdate(message.data);
        break;
      case 'messageUpdate':
        this.chatApp.syncMessageUpdate(message.data);
        break;
      case 'presenceUpdate':
        this.chatApp.syncPresenceUpdate(message.data);
        break;
      case 'typingUpdate':
        this.chatApp.syncTypingUpdate(message.data);
        break;
      case 'roomDelete':
        this.chatApp.syncRoomDelete(message.data);
        break;
    }
  }
}
// Encryption System
class EncryptionService {
  static async generateKey() {
    try {
      const key = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
      );
      const exported = await crypto.subtle.exportKey("jwk", key);
      return JSON.stringify(exported);
    } catch (error) {
      console.error("Key generation failed:", error);
      throw new Error("Failed to generate encryption key");
    }
  }
  static async importKey(keyStr) {
    try {
      const keyData = JSON.parse(keyStr);
      return await crypto.subtle.importKey(
        "jwk",
        keyData,
        { name: "AES-GCM" },
        true,
        ["encrypt", "decrypt"]
      );
    } catch (error) {
      console.error("Key import failed:", error);
      throw new Error("Invalid room key");
    }
  }
  static async encryptMessage(message, key) {
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(message);
      const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        encoded
      );
      return {
        iv: Array.from(iv).join(','),
        ciphertext: Array.from(new Uint8Array(ciphertext)).join(','),
        encrypted: true
      };
    } catch (error) {
      console.error("Encryption failed:", error);
      throw new Error("Message encryption failed");
    }
  }
  static async decryptMessage(message, key) {
    if (!message.encrypted) return message.text;
    try {
      const iv = new Uint8Array(message.iv.split(',').map(Number));
      const ciphertext = new Uint8Array(message.ciphertext.split(',').map(Number));
      const decrypted = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        ciphertext
      );
      return new TextDecoder().decode(decrypted);
    } catch (error) {
      console.error("Decryption failed:", error);
      throw new Error("Failed to decrypt message");
    }
  }
  static async hashString(str) {
    const encoder = new TextEncoder();
    const data = encoder.encode(str);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return '#' + hashHex.substring(0, 12);
  }
  static async storeUserRoomKey(userId, roomId, key) {
    const userKeys = JSON.parse(localStorage.getItem('secureChatUserKeys') || '{}');
    if (!userKeys[userId]) userKeys[userId] = {};
    userKeys[userId][roomId] = key;
    localStorage.setItem('secureChatUserKeys', JSON.stringify(userKeys));
  }
  static async getUserRoomKey(userId, roomId) {
    const userKeys = JSON.parse(localStorage.getItem('secureChatUserKeys') || '{}');
    return userKeys[userId]?.[roomId] || null;
  }
  static async removeUserRoomKey(userId, roomId) {
    try {
      const userKeys = JSON.parse(localStorage.getItem('secureChatUserKeys') || '{}');
      if (userKeys[userId] && userKeys[userId][roomId]) {
        delete userKeys[userId][roomId];
        localStorage.setItem('secureChatUserKeys', JSON.stringify(userKeys));
      }
      return true;
    } catch (error) {
      console.error('Failed to remove user room key:', error);
      return false;
    }
  }
}
// Chat Application
class SecureChat {
  constructor() {
    this.db = new JSONDatabaseService();
    this.ws = new WebSocketService(this);
    this.tabSync = new TabSyncService(this);
    this.dom = {
      loginModal: document.getElementById('login-modal'),
      createRoomModal: document.getElementById('create-room-modal'),
      editRoomModal: document.getElementById('edit-room-modal'),
      inviteModal: document.getElementById('invite-modal'),
      keyEntryModal: document.getElementById('key-entry-modal'),
      manageRoomModal: document.getElementById('manage-room-modal'),
      deleteConfirmModal: document.getElementById('delete-confirm-modal'),
      regenerateKeyModal: document.getElementById('regenerate-key-modal'),
      notification: document.getElementById('notification'),
      usernameInput: document.getElementById('username'),
      usernameError: document.getElementById('username-error'),
      loginBtn: document.getElementById('login-btn'),
      logoutBtn: document.getElementById('logout-btn'),
      currentUser: document.getElementById('current-user'),
      userIdentifier: document.getElementById('user-identifier'),
      userIndicator: document.getElementById('user-indicator'),
      roomList: document.getElementById('room-list'),
      roomHeader: document.getElementById('room-header'),
      currentRoomName: document.getElementById('current-room-name'),
      roomInfo: document.getElementById('room-info'),
      roomActions: document.getElementById('room-actions'),
      inviteBtn: document.getElementById('invite-btn'),
      manageRoomBtn: document.getElementById('manage-room-btn'),
      editRoomBtn: document.getElementById('edit-room-btn'),
      deleteRoomBtn: document.getElementById('delete-room-btn'),
      regenerateKeyBtn: document.getElementById('regenerate-key-btn'),
      messagesContainer: document.getElementById('messages-container'),
      noRoomSelected: document.getElementById('no-room-selected'),
      messageInputContainer: document.getElementById('message-input-container'),
      messageInput: document.getElementById('message-input'),
      sendBtn: document.getElementById('send-btn'),
      replyPreview: document.getElementById('reply-preview'),
      replyToUser: document.getElementById('reply-to-user'),
      replyPreviewContent: document.getElementById('reply-preview-content'),
      cancelReply: document.getElementById('cancel-reply'),
      createRoomBtn: document.getElementById('create-room-btn'),
      newRoomName: document.getElementById('new-room-name'),
      editRoomName: document.getElementById('edit-room-name'),
      privateRoomCheckbox: document.getElementById('private-room-checkbox'),
      privateRoomInfo: document.getElementById('private-room-info'),
      cancelCreateRoom: document.getElementById('cancel-create-room'),
      confirmCreateRoom: document.getElementById('confirm-create-room'),
      cancelEditRoom: document.getElementById('cancel-edit-room'),
      confirmEditRoom: document.getElementById('confirm-edit-room'),
      inviteLink: document.getElementById('invite-link'),
      copyInviteLink: document.getElementById('copy-invite-link'),
      roomKeyText: document.getElementById('room-key-text'),
      copyRoomKey: document.getElementById('copy-room-key'),
      closeInviteModal: document.getElementById('close-invite-modal'),
      keyInput: document.getElementById('key-input'),
      cancelKeyEntry: document.getElementById('cancel-key-entry'),
      submitKey: document.getElementById('submit-key'),
      onlineUsers: document.getElementById('online-users'),
      typingIndicators: document.getElementById('typing-indicators'),
      roomMembersList: document.getElementById('room-members-list'),
      inviteUsername: document.getElementById('invite-username'),
      inviteUserBtn: document.getElementById('invite-user-btn'),
      closeManageModal: document.getElementById('close-manage-modal'),
      inviteUserSection: document.getElementById('invite-user-section'),
      cancelDeleteRoom: document.getElementById('cancel-delete-room'),
      confirmDeleteRoom: document.getElementById('confirm-delete-room'),
      cancelRegenerateKey: document.getElementById('cancel-regenerate-key'),
      confirmRegenerateKey: document.getElementById('confirm-regenerate-key'),
      mobileMenuBtn: document.getElementById('mobile-menu-btn'),
      sidebar: document.getElementById('sidebar'),
      chatArea: document.getElementById('chat-area'),
      roomKeyDisplay: document.getElementById('room-key-display'),
      searchInput: document.getElementById('search-input'),
      searchIcon: document.getElementById('search-icon'),
      privateRoomSearch: document.getElementById('private-room-search')
    };
    this.state = {
      currentUser: null,
      currentRoom: null,
      currentRoomKey: null,
      isRoomOwner: false,
      rooms: {},
      privateRooms: {},
      roomKeys: {},
      roomMembers: {},
      roomPermissions: {},
      bannedUsers: {},
      silencedUsers: {},
      messages: {},
      replyingTo: null,
      onlineUsers: [],
      typingUsers: {},
      messageQueue: [],
      isSending: false,
      contextMenu: {
        messageId: null,
        userId: null,
        x: 0,
        y: 0,
        visible: false
      },
      encryptedUsernames: {}
    };
    this.typingTimeout = null;
    this.setupEventListeners();
    this.renderToken = 0;
    this.init();
    window.addEventListener('storage', (e) => {
      if (e.key === 'secureChatDB') this.reloadFromStorage();
    });
    window.addEventListener('resize', this.handleResize.bind(this));
    this.handleResize();
    window.addEventListener('online', () => this.ws.connect());
    window.addEventListener('offline', () => this.ws.disconnect());
  }
  async init() {
    await this.loadState();
    await this.ensureGeneralRoomExists();
    this.applyBranding();
    this.renderRooms();
    if (!this.state.currentUser) {
      this.dom.loginModal.classList.remove('hidden');
    } else {
      this.dom.loginModal.classList.add('hidden');
      this.dom.userIndicator.classList.remove('hidden');
      this.setUserInfoDisplay();
      this.ws.connect();
    }
    if (this.state.currentUser) this.checkForInviteLink();
  }
  applyBranding() {
    const name = typeof system === 'string' ? system : "capt'n Kat";
    const folder = typeof pathFromIcon === 'string' ? pathFromIcon : './icon';
    const src = `${folder}/${name.replace(/ /g, '')}.png`;
    document.getElementById('login-logo').src = src;
    this.dom.searchIcon.src = src;
    document.getElementById('brand-name').textContent = name.toUpperCase();
  }
  async reloadFromStorage() {
    this.db.loadFromLocalStorage();
    const s = this.state;
    Object.assign(s, { rooms: {}, privateRooms: {}, roomMembers: {}, roomPermissions: {}, bannedUsers: {}, silencedUsers: {}, messages: {} });
    const me = s.currentUser;
    await this.loadState();
    s.currentUser = me;
    this.renderRooms();
    const id = s.currentRoom;
    if (!id) return;
    if (!s.rooms[id] || s.bannedUsers[id]?.includes(me)) return this.leaveRoom();
    this.dom.currentRoomName.textContent = s.rooms[id].name;
    if (s.rooms[id].isPrivate) await this.loadRoomKey(id);
    await this.renderMessages();
  }
  leaveRoom() {
    this.state.currentRoom = null;
    this.state.currentRoomKey = null;
    this.state.replyingTo = null;
    this.dom.replyPreview.classList.add('hidden');
    this.dom.roomHeader.classList.add('hidden');
    this.dom.messageInputContainer.classList.add('hidden');
    this.renderMessages();
  }
  async loadRoomKey(roomId) {
    const saved = await EncryptionService.getUserRoomKey(this.state.currentUser, roomId);
    let key = null;
    if (saved) key = await EncryptionService.importKey(saved).catch(() => null);
    if (this.state.currentRoom === roomId) this.state.currentRoomKey = key;
    return key;
  }
  setUserInfoDisplay() {
    if (!this.state.currentUser) return;
    this.dom.currentUser.textContent = this.state.currentUser;
    const savedId = localStorage.getItem('secureChatCurrentUserId');
    if (savedId) {
      this.dom.userIdentifier.textContent = savedId;
    } else {
      EncryptionService.hashString(this.state.currentUser)
        .then(identifier => {
          this.dom.userIdentifier.textContent = identifier;
        });
    }
  }
  async processInviteLink(inviteParam) {
    try {
      const data = JSON.parse(atob(inviteParam));
      if (data.expires && data.expires < Date.now()) throw new Error('Invite expired');
      const room = this.state.rooms[data.roomId];
      if (!room) throw new Error('Room not found');
      if (room.isPrivate && data.key) {
        await EncryptionService.importKey(data.key);
        const saved = await EncryptionService.getUserRoomKey(this.state.currentUser, room.id);
        if (!saved) await EncryptionService.storeUserRoomKey(this.state.currentUser, room.id, data.key);
      }
      await this.selectRoom(room.id);
    } catch (error) {
      console.error('Invalid invite link:', error);
      this.showNotification('Invalid or expired invite link', 'error');
    }
  }


  checkForInviteLink() {
    const param = new URLSearchParams(window.location.hash.slice(1)).get('invite')
      || new URLSearchParams(window.location.search).get('invite');
    if (!param) return;
    window.history.replaceState({}, document.title, window.location.pathname);
    this.processInviteLink(param);
  }
  async ensureGeneralRoomExists() {
    if (!this.db.db.generalRoom) {
      const generalRoom = {
        id: 'general_room',
        name: 'General Chat',
        isPrivate: false,
        createdAt: new Date().toISOString(),
        createdBy: 'system'
      };
      await this.db.putItem('rooms', generalRoom);
      this.db.db.generalRoom = generalRoom;
      this.db.saveToLocalStorage();
      this.state.rooms[generalRoom.id] = generalRoom;
      this.state.messages[generalRoom.id] = [];
      this.state.roomMembers[generalRoom.id] = [];
      this.state.roomPermissions[generalRoom.id] = {};
      await this.db.putItem('roomMembers', { roomId: generalRoom.id, users: [] });
      await this.db.putItem('roomPermissions', { roomId: generalRoom.id, permissions: {} });
      this.tabSync.sendSyncMessage('roomUpdate', generalRoom);
    }
  }
  async loadState() {
    try {
      // Load rooms
      const savedRooms = await this.db.getAllItems('rooms');
      savedRooms.forEach(room => {
        this.state.rooms[room.id] = room;
      });
      // Load private rooms
      const savedPrivateRooms = await this.db.getAllItems('privateRooms');
      savedPrivateRooms.forEach(room => {
        this.state.privateRooms[room.roomId] = true;
      });
      const savedRoomKeys = await this.db.getAllItems('roomKeys');
      savedRoomKeys.forEach(key => {
        this.state.roomKeys[key.roomId] = key.key;
      });
      // Load room members
      const savedRoomMembers = await this.db.getAllItems('roomMembers');
      savedRoomMembers.forEach(members => {
        this.state.roomMembers[members.roomId] = members.users;
      });
      // Load room permissions
      const savedRoomPermissions = await this.db.getAllItems('roomPermissions');
      savedRoomPermissions.forEach(permissions => {
        this.state.roomPermissions[permissions.roomId] = permissions.permissions;
      });
      // Load banned users
      const savedBannedUsers = await this.db.getAllItems('bannedUsers');
      savedBannedUsers.forEach(banned => {
        this.state.bannedUsers[banned.roomId] = banned.users;
      });
      // Load silenced users
      const savedSilencedUsers = await this.db.getAllItems('silencedUsers');
      savedSilencedUsers.forEach(silenced => {
        this.state.silencedUsers[silenced.roomId] = silenced.users;
      });
      // Load messages
      const savedMessages = await this.db.getAllItems('messages');
      savedMessages.forEach(message => {
        if (!this.state.messages[message.roomId]) {
          this.state.messages[message.roomId] = [];
        }
        this.state.messages[message.roomId].push(message);
      });
      // Sort messages by timestamp
      Object.keys(this.state.messages).forEach(roomId => {
        this.state.messages[roomId].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
      });
      // Load current user
      const savedUser = localStorage.getItem('secureChatCurrentUser');
      if (savedUser) {
        this.state.currentUser = savedUser;
      }
    } catch (error) {
      console.error('Failed to load state:', error);
      this.showNotification('Failed to load chat data', 'error');
    }
  }
  async saveState() {
    try {
      this.db.saveToLocalStorage();
    } catch (error) {
      console.error('Failed to save state:', error);
    }
  }

  syncRoomUpdate(roomData) {
    if (!roomData || !roomData.id) return;
    this.state.rooms[roomData.id] = roomData;
    this.renderRooms();
    if (this.state.currentRoom === roomData.id) {
      this.selectRoom(roomData.id);
    }
  }
  syncRoomDelete(roomId) {
    if (!roomId) return;
    delete this.state.rooms[roomId];
    delete this.state.privateRooms[roomId];
    delete this.state.roomKeys[roomId];
    delete this.state.roomMembers[roomId];
    delete this.state.roomPermissions[roomId];
    delete this.state.bannedUsers[roomId];
    delete this.state.silencedUsers[roomId];
    delete this.state.messages[roomId];
    if (this.state.currentRoom === roomId) {
      this.state.currentRoom = null;
      this.state.currentRoomKey = null;
      this.renderMessages();
    }
    this.renderRooms();
  }
  syncMessageUpdate(messageData) {
    if (!messageData || !messageData.roomId) return;
    if (!this.state.messages[messageData.roomId]) {
      this.state.messages[messageData.roomId] = [];
    }
    const existingIndex = this.state.messages[messageData.roomId].findIndex(m => m.id === messageData.id);
    if (existingIndex >= 0) {
      this.state.messages[messageData.roomId][existingIndex] = messageData;
    } else {
      this.state.messages[messageData.roomId].push(messageData);
    }
    this.state.messages[messageData.roomId].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    if (this.state.currentRoom === messageData.roomId) {
      this.renderMessages();
    }
  }
  syncPresenceUpdate(presenceData) {
    if (!presenceData || !presenceData.users) return;
    if (presenceData.action === 'online') {
      presenceData.users.forEach(user => {
        if (!this.state.onlineUsers.includes(user)) {
          this.state.onlineUsers.push(user);
        }
      });
    } else if (presenceData.action === 'offline') {
      this.state.onlineUsers = this.state.onlineUsers.filter(user => !presenceData.users.includes(user));
    }
    this.updateOnlineUsers();
  }
  syncTypingUpdate(typingData) {
    if (!typingData || !typingData.roomId || !typingData.user) return;
    if (typingData.isTyping) {
      if (!this.state.typingUsers[typingData.roomId]) {
        this.state.typingUsers[typingData.roomId] = new Set();
      }
      this.state.typingUsers[typingData.roomId].add(typingData.user);
    } else {
      if (this.state.typingUsers[typingData.roomId]) {
        this.state.typingUsers[typingData.roomId].delete(typingData.user);
      }
    }
    this.updateTypingIndicators();
  }
  renderRooms() {
    this.dom.roomList.innerHTML = '';
    // Always show General Chat first
    if (this.state.rooms['general_room']) {
      this.renderRoomCard('general_room', this.state.rooms['general_room']);
    }
    // Show other rooms
    Object.entries(this.state.rooms).forEach(([roomId, room]) => {
      if (roomId === 'general_room') return;
      if (this.state.bannedUsers[roomId]?.includes(this.state.currentUser)) {
        return; // Skip banned rooms
      }
      this.renderRoomCard(roomId, room);
    });
  }
  renderRoomCard(roomId, room) {
    const roomElement = document.createElement('div');

    if (room.id === 'general_room') {
      roomElement.setAttribute('data-general-chat', 'true');
    }

    roomElement.className = `room-card p-3 rounded-lg cursor-pointer ${room.isPrivate ? 'private bg-gray-50' : 'bg-white'}`;
    roomElement.innerHTML = `
      <div class="flex justify-between items-center">
        <span class="font-medium">${escapeHTML(room.name)}</span>
        ${room.isPrivate ? '<span class="encrypted-badge">Encrypted</span>' : ''}
      </div>
      <div class="text-xs text-gray-500 mt-1 truncate">
        ${escapeHTML(this.getLastMessagePreview(roomId))}
      </div>
    `;

    // Add click handler for room selection
    roomElement.addEventListener('click', () => {
      this.selectRoom(roomId);
    });
    // Make room name clickable
    const roomNameElement = roomElement.querySelector('.font-medium');
    if (roomNameElement) {
      roomNameElement.style.cursor = 'pointer';
      roomNameElement.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectRoom(roomId);
      });
    }
    this.dom.roomList.appendChild(roomElement);
  }
  getLastMessagePreview(roomId) {
    const messages = this.state.messages[roomId] || [];
    if (messages.length === 0) return 'No messages yet';
    const latest = messages[messages.length - 1];
    let preview = latest.text;
    if (latest.encrypted) {
      preview = '[Encrypted message]';
    }
    return preview.substring(0, 30) + (preview.length > 30 ? '...' : '');
  }
  
  async renderMessages() {
    const token = ++this.renderToken;
    const fragment = document.createDocumentFragment();
    this.dom.messagesContainer.innerHTML = '';
    this.dom.messagesContainer.appendChild(this.dom.noRoomSelected);
    if (!this.state.currentRoom) {
      this.dom.noRoomSelected.classList.remove('hidden');
      return;
    }
    this.dom.noRoomSelected.classList.add('hidden');
    const messages = this.state.messages[this.state.currentRoom] || [];
    if (messages.length === 0) {
      const emptyState = document.createElement('div');
      emptyState.className = 'flex flex-col items-center justify-center h-full text-gray-500';
      emptyState.innerHTML = `
        <svg class="w-12 h-12 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8s-9-3.582-9-8z"/>
        </svg>
        <p>No messages yet</p>
        <p class="text-sm mt-1">Send your first message to start the conversation</p>
      `;
      this.dom.messagesContainer.appendChild(emptyState);
      return;
    }

    let hasFailedDecrypt = false;

    for (const message of messages) {
      const messageElement = document.createElement('div');
      messageElement.className = `message mb-4 fade-in ${message.user === this.state.currentUser ? 'ml-auto text-right' : 'mr-auto text-left'}`;
      const canRead = this.state.roomPermissions[this.state.currentRoom]?.[this.state.currentUser]?.canRead !== false;

      let displayUser = message.user;
      let displayUserHTML = escapeHTML(displayUser);

      if (this.state.rooms[this.state.currentRoom]?.isPrivate && message.user !== this.state.currentUser) {
        if (!this.state.encryptedUsernames[message.user]) {
          this.state.encryptedUsernames[message.user] = await EncryptionService.hashString(message.user);
        }
        displayUserHTML = this.state.encryptedUsernames[message.user];
      }

      let messageContent;
      if (message.encrypted && (!this.state.currentRoomKey || !canRead)) {
        messageContent = `
          <div class="inline-block p-3 bg-gray-100 rounded-lg relative">
            <button class="copy-message-btn">Copy</button>
            <div class="text-gray-500 italic">Encrypted message</div>
            <div class="text-xs text-gray-400 mt-1">Enter room key to view</div>
          </div>
        `;
      } else {
        let displayText = message.text;
        let decryptFailed = false;
        if (message.encrypted && this.state.currentRoomKey) {
          try {
            displayText = await EncryptionService.decryptMessage({
              iv: message.iv,
              ciphertext: message.text,
              encrypted: true
            }, this.state.currentRoomKey);
          } catch (e) {
            hasFailedDecrypt = true;
            decryptFailed = true;
            displayText = `
              <div class="encrypted-message-warning">
                <span>🔒 Message encrypted with different key</span>
              </div>
            `;
          }
        }

        if (!decryptFailed) {
          displayText = escapeHTML(displayText).replace(/https?:\/\/(?:(?!&quot;|&lt;|&gt;|&#39;)\S)+/g, url => {
            const cls = url.includes('#invite=') || url.includes('?invite=') ? 'invite-link' : 'chat-link';
            return `<a href="${url}" class="${cls}" target="_blank" rel="noopener noreferrer">${url}</a>`;
          });
        }

        let replyInfo = '';
        if (message.replyTo) {
          const repliedMessage = this.state.messages[this.state.currentRoom]?.find(m => m.id === message.replyTo);
          let repliedUserDisplay = repliedMessage?.user === this.state.currentUser ? 'You' : (
            this.state.rooms[this.state.currentRoom]?.isPrivate 
              ? await EncryptionService.hashString(repliedMessage?.user || '') 
              : repliedMessage?.user || ''
          );
          let repliedText = '';
          if (repliedMessage) {
            if (repliedMessage.encrypted && this.state.currentRoomKey && canRead) {
              try {
                repliedText = await EncryptionService.decryptMessage({
                  iv: repliedMessage.iv,
                  ciphertext: repliedMessage.text,
                  encrypted: true
                }, this.state.currentRoomKey);
              } catch (e) {
                repliedText = "[Could not decrypt]";
              }
            } else {
              repliedText = repliedMessage.text;
            }
          }
          replyInfo = `
            <div class="reply-preview text-xs text-gray-600 mb-1 border-l-2 border-blue-400 pl-2">
              <span class="reply-user">${escapeHTML(repliedUserDisplay)}:</span>
              <span class="reply-content">${escapeHTML(repliedText.substring(0, 50))}${repliedText.length > 50 ? '...' : ''}</span>
            </div>
          `;
        }

        messageContent = `
          <div class="inline-block p-3 ${message.user === this.state.currentUser ? 'bg-blue-100' : 'bg-gray-100'} rounded-lg relative message-container">
            <button class="copy-message-btn">Copy</button>
            ${replyInfo}
            <div class="font-medium ${message.user === this.state.currentUser ? 'text-blue-700' : 'text-gray-700'}">
              ${message.user === this.state.currentUser ? 'You' : displayUserHTML}
            </div>
            <div class="text-gray-800 message-content">${displayText}</div>
            ${message.encrypted ? '<div class="text-xs text-green-600 mt-1 font-semibold">🔒 End-to-end encrypted</div>' : ''}
          </div>
        `;
      }

      messageElement.innerHTML = messageContent;

      const copyBtn = messageElement.querySelector('.copy-message-btn');
      if (copyBtn) {
        copyBtn.addEventListener('click', () => {
          const content = messageElement.querySelector('.message-content')?.textContent || '';
          navigator.clipboard.writeText(content).then(() => {
            this.showNotification('Message copied to clipboard');
          });
        });
      }

      if (message.user !== this.state.currentUser) {
        messageElement.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this.showMessageContextMenu(e, message, messageElement.querySelector('.message-content')?.textContent || '');
        });
      }

      messageElement.addEventListener('click', (e) => {
        if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'A') {
          const content = messageElement.querySelector('.message-content')?.textContent || '';
          this.setReplyTo(message.id, message.user, content);
          this.dom.messageInput.focus();
        }
      });

      fragment.appendChild(messageElement);
    }
    // a newer render started while this one was decrypting
    if (token !== this.renderToken) return;
    this.dom.messagesContainer.appendChild(fragment);

    this.dom.messagesContainer.scrollTop = this.dom.messagesContainer.scrollHeight;

    if (hasFailedDecrypt) {
      const warningBox = document.createElement('div');
      warningBox.className = 'mt-4 p-3 bg-blue-50 border-l-4 border-blue-500 text-blue-700 rounded shadow-sm';
      warningBox.innerHTML = `
        <p class="font-medium mb-2">Some messages couldn't be decrypted.</p>
        <button class="enter-new-key-btn px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition">
          🔐 Enter New Room Key
        </button>
      `;
      this.dom.messagesContainer.appendChild(warningBox);

      this.dom.messagesContainer.scrollTop = this.dom.messagesContainer.scrollHeight;

      const newKeyBtn = warningBox.querySelector('.enter-new-key-btn');
      if (newKeyBtn) {
        newKeyBtn.focus();
        newKeyBtn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            this.dom.keyEntryModal.classList.remove('hidden');
            this.dom.keyInput.focus();
          }
        });
        newKeyBtn.addEventListener('click', () => {
          this.dom.keyEntryModal.classList.remove('hidden');
          this.dom.keyInput.focus();
        });
      }
    }
  }
  updateOnlineUsers() {
    if (!this.state.currentUser) return;
    this.dom.onlineUsers.innerHTML = `
      <span class="online-dot"></span>
      Online: ${escapeHTML(this.state.onlineUsers.join(', '))}
    `;
  }
  updateTypingIndicators() {
    if (!this.state.currentRoom) {
      this.dom.typingIndicators.innerHTML = '';
      return;
    }
    const typingUsers = Array.from(this.state.typingUsers[this.state.currentRoom] || [])
      .filter(u => u !== this.state.currentUser);
    if (typingUsers.length === 0) {
      this.dom.typingIndicators.innerHTML = '';
      return;
    }
    const usersText = typingUsers.length === 1 ? typingUsers[0] : 
                      `${typingUsers.slice(0, -1).join(', ')} and ${typingUsers[typingUsers.length - 1]}`;
    this.dom.typingIndicators.innerHTML = `
      <div class="typing-indicator">
        ${escapeHTML(usersText)} ${typingUsers.length === 1 ? 'is' : 'are'} typing
        <div class="typing-dots">
          <div class="typing-dot"></div>
          <div class="typing-dot"></div>
          <div class="typing-dot"></div>
        </div>
      </div>
    `;
  }
  async sendMessage() {
    if (this.state.isSending) return;
    this.state.isSending = true;
    const text = this.dom.messageInput.value.trim();
    if (!text || !this.state.currentRoom) {
      this.state.isSending = false;
      return;
    }
    const room = this.state.rooms[this.state.currentRoom];
    if (!room) {
      this.state.isSending = false;
      return;
    }
    if (this.state.silencedUsers[this.state.currentRoom]?.includes(this.state.currentUser)) {
      this.showNotification('You have been silenced in this room and cannot send messages', 'error');
      this.state.isSending = false;
      return;
    }
    const canWrite = this.state.roomPermissions[this.state.currentRoom]?.[this.state.currentUser]?.canWrite !== false;
    if (!canWrite) {
      this.showNotification('You do not have permission to send messages in this room', 'error');
      this.state.isSending = false;
      return;
    }
    if (room.isPrivate && !this.state.currentRoomKey) {
      this.showNotification('You need the room key to send messages in this private room', 'error');
      this.state.isSending = false;
      return;
    }
    const roomId = room.id;
    const message = {
      id: newId('msg'),
      user: this.state.currentUser,
      text,
      roomId,
      timestamp: new Date().toISOString(),
      replyTo: this.state.replyingTo?.id || null,
      status: 'sent'
    };
    try {
      if (room.isPrivate) {
        const encrypted = await EncryptionService.encryptMessage(text, this.state.currentRoomKey);
        message.text = encrypted.ciphertext;
        message.iv = encrypted.iv;
        message.encrypted = true;
      }
      (this.state.messages[roomId] ||= []).push(message);
      await this.db.putItem('messages', message);
      this.ws.send({ type: 'message', ...message });
      this.tabSync.sendSyncMessage('messageUpdate', message);
      this.state.replyingTo = null;
      this.dom.messageInput.value = '';
      this.dom.replyPreview.classList.add('hidden');
      this.renderRooms();
    } catch (error) {
      console.error('Failed to send message:', error);
      this.showNotification('Failed to send message', 'error');
    } finally {
      this.state.isSending = false;
      await this.renderMessages();
    }
  }
  async setReplyTo(messageId, user, content) {
    const message = this.state.messages[this.state.currentRoom]?.find(m => m.id === messageId);
    if (message) {
      this.state.replyingTo = {
        id: messageId,
        user,
        content
      };
      let displayUser = user;
      if (this.state.rooms[this.state.currentRoom]?.isPrivate && user !== this.state.currentUser) {
        if (!this.state.encryptedUsernames[user]) {
          this.state.encryptedUsernames[user] = await EncryptionService.hashString(user);
        }
        displayUser = this.state.encryptedUsernames[user];
      }
      this.dom.replyToUser.textContent = displayUser;
      this.dom.replyPreviewContent.textContent = content.substring(0, 50) + (content.length > 50 ? '...' : '');
      this.dom.replyPreview.classList.remove('hidden');
      this.dom.messageInput.focus();
    }
  }
  showMessageContextMenu(event, message, plainText) {
    document.querySelectorAll('.context-menu').forEach(m => m.remove());
    const contextMenu = document.createElement('div');
    contextMenu.className = 'context-menu';
    contextMenu.style.top = `${event.clientY}px`;
    contextMenu.style.left = `${event.clientX}px`;
    const replyOption = document.createElement('div');
    replyOption.className = 'context-menu-item';
    replyOption.textContent = 'Reply';
    replyOption.addEventListener('click', () => {
      this.setReplyTo(message.id, message.user, plainText);
      contextMenu.remove();
    });
    const copyOption = document.createElement('div');
    copyOption.className = 'context-menu-item';
    copyOption.textContent = 'Copy Message';
    copyOption.addEventListener('click', () => {
      navigator.clipboard.writeText(plainText).then(() => {
        this.showNotification('Message copied to clipboard');
      });
      contextMenu.remove();
    });
    contextMenu.appendChild(replyOption);
    contextMenu.appendChild(copyOption);
    document.body.appendChild(contextMenu);
    const removeMenu = () => {
      contextMenu.remove();
    };
    document.addEventListener('click', removeMenu, { once: true });
  }
  showNotification(message, type = 'info') {
    const notification = this.dom.notification;
    const bgColor = type === 'error' ? 'red' : type === 'success' ? 'green' : 'blue';
    notification.className = `fixed bottom-4 right-4 bg-${bgColor}-600 text-white px-4 py-2 rounded-lg shadow-lg transform translate-y-0 opacity-100 transition-all duration-300 z-50`;
    notification.textContent = message;
    setTimeout(() => {
      notification.className = notification.className.replace('translate-y-0 opacity-100', 'translate-y-10 opacity-0');
    }, 3000);
  }

  showEditRoomModal(roomId) {
    const room = this.state.rooms[roomId];
    if (!room) return;
    this.dom.editRoomName.value = room.name;
    this.dom.editRoomModal.classList.remove('hidden');
  }
  showDeleteConfirmModal(roomId) {
    this.dom.deleteConfirmModal.classList.remove('hidden');
  }
  showRegenerateKeyModal(roomId) {
    this.dom.regenerateKeyModal.classList.remove('hidden');
  }
  showKeyEntryModal(roomId) {
    this.dom.keyEntryModal.classList.remove('hidden');
  }


  showInviteModal(roomId, roomKey = null) {
  const room = this.state.rooms[roomId];
  if (!room) return;

  const inviteData = {
roomId,
key: roomKey || null,
timestamp: Date.now(),
/*    expires: Date.now() + (7 * 24 * 60 * 60 * 1000) */
  expires: Date.now() + (24 * 60 * 60 * 1000) // 24 hours from now
  };
  
  const encryptedData = btoa(JSON.stringify(inviteData));
  const inviteLink = `${window.location.origin}${window.location.pathname}#invite=${encryptedData}`;

  this.dom.inviteLink.value = inviteLink;

  if (room.isPrivate && roomKey) {
this.dom.roomKeyDisplay.classList.remove('hidden');
this.dom.roomKeyText.textContent = roomKey;
  } else {
this.dom.roomKeyDisplay.classList.add('hidden');
  }

  this.dom.inviteModal.classList.remove('hidden');
}
  showManageRoomModal(roomId) {
    const room = this.state.rooms[roomId];
    if (!room) return;

    // Clear previous content
    this.dom.roomMembersList.innerHTML = '';
    const members = this.state.roomMembers[roomId] || [];
    const bannedUsers = this.state.bannedUsers[roomId] || [];
    const silencedUsers = this.state.silencedUsers[roomId] || [];

    // Create section for current members (excluding banned users)
    if (members.length > 0) {
      const membersHeader = document.createElement('h3');
      membersHeader.className = 'font-medium text-gray-700 mb-2';
      membersHeader.textContent = 'Room Members';
      this.dom.roomMembersList.appendChild(membersHeader);

      members.forEach(member => {
        if (bannedUsers.includes(member)) return;

        const memberElement = document.createElement('div');
        memberElement.className = 'p-2 border-b last:border-b-0 flex justify-between items-center';

        const memberInfo = document.createElement('div');
        memberInfo.className = 'flex items-center';
        
        const memberName = document.createElement('span');
        memberName.textContent = member;
        if (member === room.createdBy) {
          memberName.innerHTML += ' <span class="text-xs text-blue-600 ml-1">(Owner)</span>';
        }

        memberInfo.appendChild(memberName);
        memberElement.appendChild(memberInfo);

        // Only show actions if current user is owner
        if (room.createdBy === this.state.currentUser && member !== this.state.currentUser) {
          const memberActions = document.createElement('div');
          memberActions.className = 'flex gap-2';

          // Ban button
          const banButton = document.createElement('button');
          banButton.className = 'text-xs bg-red-100 text-red-600 px-2 py-1 rounded hover:bg-red-200';
          banButton.textContent = 'Ban';
          banButton.addEventListener('click', async () => {
            if (confirm(`Are you sure you want to ban ${member} from this room?`)) {
              if (!this.state.bannedUsers[roomId]) {
                this.state.bannedUsers[roomId] = [];
              }
              this.state.bannedUsers[roomId].push(member);
              await this.db.putItem('bannedUsers', { roomId, users: this.state.bannedUsers[roomId] });
              this.showNotification(`${member} has been banned`);
              this.showManageRoomModal(roomId);
              
              // If banned user is in the room, kick them out
              if (this.state.currentRoom === roomId && this.state.currentUser === member) {
                this.state.currentRoom = null;
                this.state.currentRoomKey = null;
                this.renderMessages();
              }
            }
          });

          // Mute/Unmute button
          const isMuted = silencedUsers.includes(member);
          const muteButton = document.createElement('button');
          muteButton.className = `text-xs ${isMuted ? 'bg-green-100 text-green-600' : 'bg-yellow-100 text-yellow-600'} px-2 py-1 rounded hover:bg-gray-200`;
          muteButton.textContent = isMuted ? 'Unmute' : 'Mute';
          muteButton.addEventListener('click', async () => {
            if (!this.state.silencedUsers[roomId]) {
              this.state.silencedUsers[roomId] = [];
            }

            if (isMuted) {
              this.state.silencedUsers[roomId] = this.state.silencedUsers[roomId].filter(u => u !== member);
            } else {
              this.state.silencedUsers[roomId].push(member);
            }

            await this.db.putItem('silencedUsers', { roomId, users: this.state.silencedUsers[roomId] });
            this.showNotification(`${member} has been ${isMuted ? 'unmuted' : 'muted'}`);
            this.showManageRoomModal(roomId);
          });

          memberActions.appendChild(muteButton);
          memberActions.appendChild(banButton);
          memberElement.appendChild(memberActions);
        }

        this.dom.roomMembersList.appendChild(memberElement);
      });
    }

    // Create section for banned users
    if (bannedUsers.length > 0) {
      const bannedHeader = document.createElement('h3');
      bannedHeader.className = 'font-medium text-gray-700 mb-2 mt-4';
      bannedHeader.textContent = 'Banned Users';
      this.dom.roomMembersList.appendChild(bannedHeader);

      bannedUsers.forEach(user => {
        const bannedElement = document.createElement('div');
        bannedElement.className = 'p-2 border-b last:border-b-0 flex justify-between items-center';

        const userName = document.createElement('span');
        userName.textContent = user;
        bannedElement.appendChild(userName);

        // Only show unban button if current user is owner
        if (room.createdBy === this.state.currentUser) {
          const unbanButton = document.createElement('button');
          unbanButton.className = 'text-xs bg-green-100 text-green-600 px-2 py-1 rounded hover:bg-green-200';
          unbanButton.textContent = 'Unban';
          unbanButton.addEventListener('click', async () => {
            if (confirm(`Are you sure you want to unban ${user}?`)) {
              this.state.bannedUsers[roomId] = this.state.bannedUsers[roomId].filter(u => u !== user);
              await this.db.putItem('bannedUsers', { roomId, users: this.state.bannedUsers[roomId] });
              this.showNotification(`${user} has been unbanned`);
              this.showManageRoomModal(roomId);
            }
          });
          bannedElement.appendChild(unbanButton);
        }

        this.dom.roomMembersList.appendChild(bannedElement);
      });
    }

    // Show invite section only if user has permission
    if (this.state.roomPermissions[roomId]?.[this.state.currentUser]?.canWrite !== false) {
      this.dom.inviteUserSection.classList.remove('hidden');
    } else {
      this.dom.inviteUserSection.classList.add('hidden');
    }

    // Fix for close button not working
    this.dom.closeManageModal.onclick = (e) => {
      e.stopPropagation();
      this.dom.manageRoomModal.classList.add('hidden');
    };

    // Show modal
    this.dom.manageRoomModal.classList.remove('hidden');
  }
  closeAllModals() {
    this.dom.createRoomModal.classList.add('hidden');
    this.dom.editRoomModal.classList.add('hidden');
    this.dom.inviteModal.classList.add('hidden');
    this.dom.keyEntryModal.classList.add('hidden');
    this.dom.manageRoomModal.classList.add('hidden');
    this.dom.deleteConfirmModal.classList.add('hidden');
    this.dom.regenerateKeyModal.classList.add('hidden');

    // Clear input fields when closing modals
    this.dom.newRoomName.value = '';
    this.dom.editRoomName.value = '';
    this.dom.keyInput.value = '';
    this.dom.inviteUsername.value = '';
  }
// Update your selectRoom method to focus on key input when needed
async selectRoom(roomId) {
  const room = this.state.rooms[roomId];
  if (!room) return;

  // Check if user is banned from the room
  if (this.state.bannedUsers[roomId]?.includes(this.state.currentUser)) {
this.showNotification("You are banned from this room", "error");
return;
  }

  if (this.state.currentRoom !== roomId) {
this.state.currentRoomKey = null;
this.state.replyingTo = null;
this.state.encryptedUsernames = {};
this.dom.replyPreview.classList.add('hidden');
this.dom.messageInput.value = '';
  }
  this.state.currentRoom = roomId;

  // Close sidebar on mobile
  if (window.innerWidth < 768) {
this.dom.sidebar.classList.remove('open');
  }

  // Update UI to show current room
  this.dom.currentRoomName.textContent = room.name;
  this.dom.roomHeader.classList.remove('hidden');
  this.dom.messageInputContainer.classList.remove('hidden');



  // Show/hide room actions based on ownership
  this.dom.inviteBtn.classList.toggle('hidden', !room.isPrivate || room.createdBy !== this.state.currentUser);
  this.dom.manageRoomBtn.classList.toggle('hidden', room.createdBy !== this.state.currentUser);
  this.dom.editRoomBtn.classList.toggle('hidden', room.createdBy !== this.state.currentUser);
  this.dom.deleteRoomBtn.classList.toggle('hidden', room.createdBy !== this.state.currentUser || roomId === 'general_room');
  this.dom.regenerateKeyBtn.classList.toggle('hidden', !room.isPrivate || room.createdBy !== this.state.currentUser);

  this.dom.inviteBtn.onclick = async () =>
    this.showInviteModal(roomId, await EncryptionService.getUserRoomKey(this.state.currentUser, roomId));
  this.dom.manageRoomBtn.onclick = () => this.showManageRoomModal(roomId);
  this.dom.editRoomBtn.onclick = () => this.showEditRoomModal(roomId);
  this.dom.deleteRoomBtn.onclick = () => this.showDeleteConfirmModal(roomId);
  this.dom.regenerateKeyBtn.onclick = () => this.showRegenerateKeyModal(roomId);

  // Handle private room key requirements
  if (room.isPrivate) {
this.dom.roomInfo.innerHTML = `
  <span class="text-green-600">🔒 Private room</span>
  <span class="text-gray-500 text-sm"> - End-to-end encrypted</span>
`;

const key = await this.loadRoomKey(roomId);
if (this.state.currentRoom !== roomId) return;
if (!key) this.showKeyEntryModal(roomId);
  } else {
this.dom.roomInfo.innerHTML = `
  <span class="text-gray-600">Public room</span>
  <span class="text-gray-500 text-sm"> - Anyone can join</span>
`;
  }
  await this.renderMessages();
  if (!room.isPrivate || this.state.currentRoomKey) this.dom.messageInput.focus();
}

// Update your showKeyEntryModal method to focus on input
showKeyEntryModal(roomId) {
  this.dom.keyEntryModal.classList.remove('hidden');
  this.dom.keyInput.value = '';
  
  // Focus on the input field with slight delay for modal animation
  setTimeout(() => {
this.dom.keyInput.focus();
  }, 100);
  
}
  setupEventListeners() {

    /*links*/
    // Handle click events on invite links
document.addEventListener('click', (e) => {
  if (e.target.classList.contains('invite-link')) {
e.preventDefault();
const url = new URL(e.target.getAttribute('href'), window.location.href);
this.processInviteLink(new URLSearchParams(url.hash.slice(1)).get('invite') || url.searchParams.get('invite'));
  }
});

    /*Mobile menu toggle*/
    this.dom.mobileMenuBtn.addEventListener('click', () => {
      this.dom.sidebar.classList.toggle('open');
    });

    // Search input handling
    this.dom.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.dom.searchInput.value = ''; this.renderRooms(); return; }
      const searchTerm = this.dom.searchInput.value.trim().toLowerCase();
      const roomsContainer = this.dom.roomList;

      // Select all possible selectable items including General Chat
      let items = Array.from(roomsContainer.querySelectorAll('.room-card, .p-2.bg-white, [data-general-chat]'));

      if (items.length === 0) return;

      // Filter based on search term
      if (searchTerm) {
        items = items.filter(item => {
          const nameEl = item.querySelector('.font-medium');
          return nameEl && nameEl.textContent.toLowerCase().includes(searchTerm);
        });
      }

      // Find previously selected index
      let selectedIndex = items.findIndex(item =>
        item.classList.contains('bg-blue-100') || item.classList.contains('bg-gray-200')
      );

      // Handle arrow keys
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();

        if (selectedIndex === -1) {
          selectedIndex = 0; // Start from first item
        } else {
          const direction = e.key === 'ArrowDown' ? 1 : -1;
          selectedIndex = (selectedIndex + direction + items.length) % items.length;
        }

        // Remove previous highlights
        items.forEach(item => {
          item.classList.remove('bg-blue-100', 'bg-gray-200');
        });

        // Add highlight to new selected item
        const selectedItem = items[selectedIndex];
        selectedItem.classList.add('bg-blue-100');

        // Scroll into view
        selectedItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      // Handle Enter key
      if (e.key === 'Enter') {
        e.preventDefault();

        if (selectedIndex > -1) {
          const selectedItem = items[selectedIndex];

          // Check if it's a room
          const roomId = Object.values(this.state.rooms).find(r => {
            const nameEl = selectedItem.querySelector('.font-medium');
            return nameEl && r.name === nameEl.textContent;
          })?.id;

          // If room found, select it
          if (roomId) {
            this.selectRoom(roomId);
          } else {
            // Otherwise assume it's a user
            const username = selectedItem.querySelector('.font-medium')?.textContent.trim();
            if (username) {
              this.openPrivateChatWith(username);
            }
          }

          // Clear highlight after selection
          items.forEach(item => {
            item.classList.remove('bg-blue-100', 'bg-gray-200');
          });
        }
      }

      // Handle Escape key
      if (e.key === 'Escape') {
        e.preventDefault();

        // Clear highlight
        items.forEach(item => {
          item.classList.remove('bg-blue-100', 'bg-gray-200');
        });

        // Keep focus on input
        this.dom.searchInput.focus();
      }
    });

    this.dom.editRoomName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.dom.confirmEditRoom.click();
      } else if (e.key === 'Escape') {
        this.dom.editRoomModal.classList.add('hidden');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeAllModals();
        this.dom.privateRoomSearch.classList.add('hidden');
        this.dom.searchInput.value = '';
        this.renderRooms();
      }
    });

    // Click outside modal to close
    document.addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-overlay') && e.target !== this.dom.loginModal) {
        this.closeAllModals();
      }
    });

    // Room list keyboard navigation
    this.dom.roomList.addEventListener('keydown', (e) => {
      const rooms = Array.from(this.dom.roomList.querySelectorAll('.room-card'));
      if (rooms.length === 0) return;

      let selectedIndex = rooms.findIndex(room =>
        room.classList.contains('bg-blue-100') || room.classList.contains('bg-gray-200')
      );

      if (selectedIndex === -1) {
        // Always start at index 0 (General Chat)
        selectedIndex = 0;
      }

      const generalChatIndex = rooms.findIndex(r => r.hasAttribute('data-general-chat'));
      if (generalChatIndex > -1 && selectedIndex === -1) {
        selectedIndex = generalChatIndex;
      }

      // Remove current highlight
      rooms.forEach(room => {
        room.classList.remove('bg-blue-100');
        room.classList.remove('bg-gray-200');
      });

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIndex = Math.min(selectedIndex + 1, rooms.length - 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIndex = Math.max(selectedIndex - 1, 0);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const roomId = Object.values(this.state.rooms).find(
          r => r.name === rooms[selectedIndex].querySelector('.font-medium')?.textContent
        )?.id;

        if (roomId) {
          this.selectRoom(roomId);
        }
        return;
      } else {
        return;
      }

      // Highlight selected item
      rooms[selectedIndex].classList.add('bg-blue-100');

      // Scroll into view
      rooms[selectedIndex].scrollIntoView({ behavior: 'auto', block: 'nearest' });
    });

    // Message input handling
    this.dom.messageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      } else if (e.key === 'Escape') {
        const input = this.dom.messageInput;
        if (input.value.trim()) {
          input.value = '';
         /* this.showNotification("Message draft cleared");*/
        } else {
          this.dom.searchInput.focus();
        }
      }
    });

    const handleLogin = async () => {
      const username = this.dom.usernameInput.value.trim();
      if (!username) {
        this.dom.usernameError.textContent = 'Please enter a username';
        this.dom.usernameError.classList.remove('hidden');
        return;
      }
      if (username.length > 20) {
        this.dom.usernameError.textContent = 'Username must be 20 characters or less';
        this.dom.usernameError.classList.remove('hidden');
        return;
      }

      try {
        // Generate unique encrypted ID for this login session
        const encryptedId = await generateEncryptedId(username);

        // Store both username and unique ID
        this.state.currentUser = username;
        this.state.currentUserId = encryptedId;

        // Set display with hashed identifier
        this.dom.currentUser.textContent = username;
        this.dom.userIdentifier.textContent = encryptedId;

        this.dom.userIndicator.classList.remove('hidden');
        this.dom.loginModal.classList.add('hidden');

        // Focus the search input after successful login
        this.dom.searchInput.focus();

        // Save to localStorage with unique ID
        localStorage.setItem('secureChatCurrentUser', username);
        localStorage.setItem('secureChatCurrentUserId', encryptedId);

        this.ws.connect();
        this.renderRooms();
        this.checkForInviteLink();
      } catch (error) {
        console.error('ID generation failed:', error);
        alert('Failed to generate secure session ID. Please try again.');
      }
    };

    this.dom.keyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.dom.submitKey.click();
      }
    });
    this.dom.loginBtn.addEventListener('click', handleLogin);
    this.dom.usernameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        handleLogin();
      }
    });
    this.dom.logoutBtn.addEventListener('click', async () => {
      localStorage.removeItem('secureChatCurrentUser');
      this.state.currentUser = null;
      this.leaveRoom();
      this.dom.userIndicator.classList.add('hidden');
      this.dom.loginModal.classList.remove('hidden');
      this.renderRooms();
      this.dom.usernameInput.value = '';
      this.dom.usernameError.classList.add('hidden');
      localStorage.removeItem('secureChatCurrentUserId');
      this.ws.disconnect();
    });
    this.dom.createRoomBtn.addEventListener('click', () => {
      this.dom.createRoomModal.classList.remove('hidden');
      this.dom.newRoomName.focus();
    });
    this.dom.newRoomName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const name = this.dom.newRoomName.value.trim();
        const isPrivate = this.dom.privateRoomCheckbox.checked;
        if (!name) {
          alert('Please enter a room name');
          return;
        }
        this.createRoom(name, isPrivate);
        this.dom.createRoomModal.classList.add('hidden');
        this.dom.newRoomName.value = '';
        this.dom.privateRoomCheckbox.checked = false;
        this.dom.privateRoomInfo.classList.add('hidden');
      } else if (e.key === 'Escape') {
        e.preventDefault();

        const currentInput = this.dom.newRoomName.value.trim();

        if (currentInput !== '') {
          this.dom.newRoomName.value = '';
          this.showNotification("Room name cleared");
        } else {
          this.dom.createRoomModal.classList.add('hidden');
          this.dom.newRoomName.value = '';
          this.dom.privateRoomCheckbox.checked = false;
          this.dom.privateRoomInfo.classList.add('hidden');
        }
      }
    });
    this.dom.cancelCreateRoom.addEventListener('click', () => {
      this.dom.createRoomModal.classList.add('hidden');
      this.dom.newRoomName.value = '';
      this.dom.privateRoomCheckbox.checked = false;
      this.dom.privateRoomInfo.classList.add('hidden');
    });
    this.dom.privateRoomCheckbox.addEventListener('change', () => {
      this.dom.privateRoomInfo.classList.toggle('hidden', !this.dom.privateRoomCheckbox.checked);
    });
    this.dom.confirmCreateRoom.addEventListener('click', async () => {
      const name = this.dom.newRoomName.value.trim();
      const isPrivate = this.dom.privateRoomCheckbox.checked;
      if (!name) {
        alert('Please enter a room name');
        return;
      }
      await this.createRoom(name, isPrivate);
      this.dom.createRoomModal.classList.add('hidden');
      this.dom.newRoomName.value = '';
      this.dom.privateRoomCheckbox.checked = false;
      this.dom.privateRoomInfo.classList.add('hidden');
    });
    this.dom.confirmEditRoom.addEventListener('click', async () => {
      const roomId = this.state.currentRoom;
      const newName = this.dom.editRoomName.value.trim();
      if (!roomId || !newName) {
        alert('Invalid room or empty name');
        return;
      }
      await this.editRoom(roomId, newName);
      this.dom.editRoomModal.classList.add('hidden');
    });
    this.dom.cancelEditRoom.addEventListener('click', () => {
      this.dom.editRoomModal.classList.add('hidden');
    });
    this.dom.confirmDeleteRoom.addEventListener('click', async () => {
      const roomId = this.state.currentRoom;
      if (!roomId) return;
      await this.deleteRoom(roomId);
      this.dom.deleteConfirmModal.classList.add('hidden');
    });
    this.dom.cancelDeleteRoom.addEventListener('click', () => {
      this.dom.deleteConfirmModal.classList.add('hidden');
    });
    this.dom.confirmRegenerateKey.addEventListener('click', async () => {
      const roomId = this.state.currentRoom;
      if (!roomId) return;
      await this.regenerateRoomKey(roomId);
      this.dom.regenerateKeyModal.classList.add('hidden');
    });
    this.dom.cancelRegenerateKey.addEventListener('click', () => {
      this.dom.regenerateKeyModal.classList.add('hidden');
    });
    this.dom.submitKey.addEventListener('click', async () => {
      const roomId = this.state.currentRoom;
      const key = this.dom.keyInput.value.trim();
      if (!roomId || !key) {
        alert('Please enter a room key');
        return;
      }
      try {
        // Import the key
        const importedKey = await EncryptionService.importKey(key);
        // Store the key securely for this user/room
        await EncryptionService.storeUserRoomKey(this.state.currentUser, roomId, key);
        // Update state
        this.state.currentRoomKey = importedKey;
        this.showNotification("👋 Welcome, you are in chat now", "success");
        // Close modal and render messages
        this.dom.keyEntryModal.classList.add('hidden');
        await this.renderMessages();
      } catch (error) {
        console.error('Failed to submit key:', error);
        alert('Invalid room key');
      } finally {
        this.dom.keyInput.value = '';
      }
    });
    this.dom.cancelKeyEntry.addEventListener('click', () => {
      this.dom.keyEntryModal.classList.add('hidden');
      this.dom.keyInput.value = '';
      this.leaveRoom();
    });
    this.dom.copyInviteLink.addEventListener('click', () => {
      navigator.clipboard.writeText(this.dom.inviteLink.value).then(() => {
        this.showNotification('Invitation link copied to clipboard');
      });
    });
    this.dom.copyRoomKey.addEventListener('click', () => {
      navigator.clipboard.writeText(this.dom.roomKeyText.textContent).then(() => {
        this.showNotification('Room key copied to clipboard');
      });
    });
    this.dom.closeInviteModal.addEventListener('click', () => {
      this.dom.inviteModal.classList.add('hidden');
    });
    this.dom.sendBtn.addEventListener('click', () => this.sendMessage());
    this.dom.messageInput.addEventListener('input', () => {
      if (this.state.currentRoom && this.state.currentUser) {
        this.ws.send({
          type: 'typing',
          roomId: this.state.currentRoom,
          user: this.state.currentUser,
          isTyping: true
        });

        clearTimeout(this.typingTimeout);
        this.typingTimeout = setTimeout(() => {
          this.ws.send({
            type: 'typing',
            roomId: this.state.currentRoom,
            user: this.state.currentUser,
            isTyping: false
          });
        }, 1000);
      }
    });
    this.dom.cancelReply.addEventListener('click', () => {
      this.state.replyingTo = null;
      this.dom.replyPreview.classList.add('hidden');
    });
    // Search functionality
    this.dom.searchInput.addEventListener('input', () => {
      const searchTerm = this.dom.searchInput.value.trim().toLowerCase();
      if (!searchTerm) {
        this.renderRooms();
        return;
      }
      this.dom.roomList.innerHTML = '';
      const filteredRooms = Object.values(this.state.rooms).filter(room => {
        return room.name.toLowerCase().includes(searchTerm) &&
               !room.isPrivate &&
               !this.state.bannedUsers[room.id]?.includes(this.state.currentUser);
      });
      const filteredUsers = this.state.onlineUsers.filter(user => user.toLowerCase().includes(searchTerm));
      if (filteredRooms.length > 0) {
        const roomsHeader = document.createElement('h3');
        roomsHeader.className = 'font-medium text-gray-700 mb-2 mt-4';
        roomsHeader.textContent = 'Public Rooms';
        this.dom.roomList.appendChild(roomsHeader);
        filteredRooms.forEach(room => {
          this.renderRoomCard(room.id, room);
        });
      }
      if (filteredUsers.length > 0) {
        const usersHeader = document.createElement('h3');
        usersHeader.className = 'font-medium text-gray-700 mb-2 mt-4';
        usersHeader.textContent = 'Online Users';
        this.dom.roomList.appendChild(usersHeader);
        filteredUsers.forEach(user => {
          const userElement = document.createElement('div');
          userElement.className = 'p-2 bg-white rounded-lg cursor-pointer hover:bg-gray-50';
          userElement.addEventListener('click', () => this.openPrivateChatWith(user));
          userElement.innerHTML = `
            <div class="flex items-center">
              <span class="online-dot"></span>
              <span class="font-medium">${escapeHTML(user)}</span>
            </div>
          `;
          this.dom.roomList.appendChild(userElement);
        });
      }
      if (filteredRooms.length === 0 && filteredUsers.length === 0) {
        const noResults = document.createElement('div');
        noResults.className = 'text-center text-gray-500 py-4';
        noResults.textContent = 'No matching rooms or users found';
        this.dom.roomList.appendChild(noResults);
      }
    });
    this.dom.searchIcon.addEventListener('click', () => {
      this.dom.privateRoomSearch.classList.toggle('hidden');
      this.dom.privateRoomSearch.focus();
    });
    this.dom.privateRoomSearch.addEventListener('input', () => {
      const searchTerm = this.dom.privateRoomSearch.value.trim().toLowerCase();
      this.dom.roomList.innerHTML = '';
      if (!searchTerm) {
        this.renderRooms();
        return;
      }
      const filteredPrivateRooms = Object.values(this.state.rooms).filter(room => {
        return room.isPrivate && room.name.toLowerCase().includes(searchTerm) &&
               !this.state.bannedUsers[room.id]?.includes(this.state.currentUser);
      });
      if (filteredPrivateRooms.length === 0) {
        const noResults = document.createElement('div');
        noResults.className = 'text-center text-gray-500 py-4';
        noResults.textContent = 'No private rooms found';
        this.dom.roomList.appendChild(noResults);
        return;
      }
      const roomsHeader = document.createElement('h3');
      roomsHeader.className = 'font-medium text-gray-700 mb-2 mt-4';
      roomsHeader.textContent = 'Private Rooms';
      this.dom.roomList.appendChild(roomsHeader);
      filteredPrivateRooms.forEach(room => {
        this.renderRoomCard(room.id, room);
      });
    });
    document.addEventListener('click', (e) => {
      const isClickInsideIcon = this.dom.searchIcon.contains(e.target);
      const isClickInsideSearchBox = this.dom.privateRoomSearch.contains(e.target);
      if (!isClickInsideIcon && !isClickInsideSearchBox && !this.dom.privateRoomSearch.classList.contains('hidden')) {
        this.dom.privateRoomSearch.classList.add('hidden');
        this.dom.privateRoomSearch.value = '';
        this.renderRooms();
      }
    });
    // Enter on the invite field / button, bound once; always targets the open room
    this.dom.inviteUserBtn.addEventListener('click', () => this.inviteUser());
    this.dom.inviteUsername.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.inviteUser();
    });
  }
  async inviteUser() {
    const roomId = this.state.currentRoom;
    const username = this.dom.inviteUsername.value.trim();
    if (!roomId || !username) return;
    if (this.state.rooms[roomId]?.createdBy !== this.state.currentUser) return;
    if (username === this.state.currentUser) return this.showNotification("You can't invite yourself", 'error');
    if (this.state.bannedUsers[roomId]?.includes(username)) return this.showNotification('This user is banned from the room', 'error');
    const members = (this.state.roomMembers[roomId] ||= []);
    if (members.includes(username)) return this.showNotification(`${username} is already in the room`, 'error');
    members.push(username);
    await this.db.putItem('roomMembers', { roomId, users: members });
    this.showNotification(`Invited ${username} to the room`);
    this.dom.inviteUsername.value = '';
    this.showManageRoomModal(roomId);
  }
  async createRoom(name, isPrivate = false) {
    try {
      const roomId = newId('room');
      const newRoom = {
        id: roomId,
        name,
        isPrivate,
        createdAt: new Date().toISOString(),
        createdBy: this.state.currentUser
      };
      await this.db.putItem('rooms', newRoom);
      this.state.rooms[roomId] = newRoom;
      this.state.messages[roomId] = [];
      this.state.roomMembers[roomId] = [this.state.currentUser];
      this.state.roomPermissions[roomId] = {
        [this.state.currentUser]: {
          canRead: true,
          canWrite: true,
          isOwner: true
        }
      };
      await this.db.putItem('roomMembers', { roomId, users: [this.state.currentUser] });
      await this.db.putItem('roomPermissions', { roomId, permissions: this.state.roomPermissions[roomId] });
      if (isPrivate) {
        try {
          const roomKey = await EncryptionService.generateKey();
          await this.db.putItem('privateRooms', { roomId });
          this.state.privateRooms[roomId] = true;
          this.state.roomMembers[roomId] = [this.state.currentUser];
          await EncryptionService.storeUserRoomKey(this.state.currentUser, roomId, roomKey);
          this.showInviteModal(roomId, roomKey);
        } catch (error) {
          console.error('Failed to create private room:', error);
          await this.db.deleteItem('rooms', roomId);
          delete this.state.rooms[roomId];
          delete this.state.messages[roomId];
          this.showNotification('Failed to create encrypted room', 'error');
          return;
        }
      } else {
        this.state.roomMembers[roomId] = [this.state.currentUser];
        this.state.roomPermissions[roomId] = {
          [this.state.currentUser]: {
            canRead: true,
            canWrite: true,
            isOwner: true
          }
        };
        await this.db.putItem('roomMembers', { roomId, users: [this.state.currentUser] });
        await this.db.putItem('roomPermissions', { roomId, permissions: this.state.roomPermissions[roomId] });
      }
      this.tabSync.sendSyncMessage('roomUpdate', newRoom);
      this.renderRooms();
      await this.selectRoom(roomId);
      this.showNotification(`Created ${isPrivate ? 'private' : 'public'} room: ${name}`);
      return roomId;
    } catch (error) {
      console.error('Error creating room:', error);
      this.showNotification('Failed to create room', 'error');
    }
  }
  async editRoom(roomId, newName) {
    try {
      const room = this.state.rooms[roomId];
      if (!room) {
        this.showNotification('Room not found', 'error');
        return;
      }
      if (room.createdBy !== this.state.currentUser) {
        this.showNotification('Only room owner can edit the room', 'error');
        return;
      }
      room.name = newName;
      await this.db.putItem('rooms', room);
      this.tabSync.sendSyncMessage('roomUpdate', room);
      this.renderRooms();
      if (this.state.currentRoom === roomId) {
        this.dom.currentRoomName.textContent = newName;
      }
      this.showNotification('Room updated successfully');
    } catch (error) {
      console.error('Error editing room:', error);
      this.showNotification('Failed to update room', 'error');
    }
  }
  async deleteRoom(roomId) {
    try {
      const room = this.state.rooms[roomId];
      if (!room) {
        this.showNotification('Room not found', 'error');
        return;
      }
      if (room.createdBy !== this.state.currentUser) {
        this.showNotification('Only room owner can delete the room', 'error');
        return;
      }
      if (roomId === 'general_room') {
        this.state.messages[roomId] = [];
        for (const [id, m] of Object.entries(this.db.db.messages)) {
          if (m.roomId === roomId) await this.db.deleteItem('messages', id);
        }
        this.showNotification('General chat cleared');
        if (this.state.currentRoom === roomId) {
          this.renderMessages();
        }
        return;
      }
      await this.db.deleteItem('rooms', roomId);
      await this.db.deleteItem('privateRooms', roomId);
      await this.db.deleteItem('roomKeys', roomId);
      await this.db.deleteItem('roomMembers', roomId);
      await this.db.deleteItem('roomPermissions', roomId);
      await this.db.deleteItem('bannedUsers', roomId);
      await this.db.deleteItem('silencedUsers', roomId);
      const messages = this.state.messages[roomId] || [];
      for (const message of messages) {
        await this.db.deleteItem('messages', message.id);
      }
      delete this.state.rooms[roomId];
      delete this.state.privateRooms[roomId];
      delete this.state.roomKeys[roomId];
      delete this.state.roomMembers[roomId];
      delete this.state.roomPermissions[roomId];
      delete this.state.bannedUsers[roomId];
      delete this.state.silencedUsers[roomId];
      delete this.state.messages[roomId];
      if (this.state.currentRoom === roomId) {
        this.leaveRoom();
      }
      this.tabSync.sendSyncMessage('roomDelete', roomId);
      this.renderRooms();
      this.showNotification('Room deleted permanently');
    } catch (error) {
      console.error('Error deleting room:', error);
      this.showNotification('Failed to delete room', 'error');
    }
  }
async regenerateRoomKey(roomId) {
  try {
const room = this.state.rooms[roomId];
if (!room || !room.isPrivate) {
  this.showNotification('Not a private room', 'error');
  return;
}
if (room.createdBy !== this.state.currentUser) {
  this.showNotification('Only room owner can regenerate keys', 'error');
  return;
}

// 1. Generate new key
const newKey = await EncryptionService.generateKey();
const importedNewKey = await EncryptionService.importKey(newKey);

// 2. Get the old key to decrypt existing messages
const oldKeyStr = await EncryptionService.getUserRoomKey(this.state.currentUser, roomId);
let oldKey = null;
if (oldKeyStr) {
  oldKey = await EncryptionService.importKey(oldKeyStr);
}

// 5. Clear ALL cached keys for this room
const members = this.state.roomMembers[roomId] || [];
for (const member of members) {
  await EncryptionService.removeUserRoomKey(member, roomId);
}

// 6. Store new key for current user
await EncryptionService.storeUserRoomKey(this.state.currentUser, roomId, newKey);

// 3. Re-encrypt all existing messages with new key
const messages = this.state.messages[roomId] || [];
for (const message of messages) {
  if (message.encrypted && oldKey) {
    try {
      // Decrypt with old key
      const decrypted = await EncryptionService.decryptMessage({
        iv: message.iv,
        ciphertext: message.text,
        encrypted: true
      }, oldKey);

      // Re-encrypt with new key
      const reencrypted = await EncryptionService.encryptMessage(decrypted, importedNewKey);
      message.text = reencrypted.ciphertext;
      message.iv = reencrypted.iv;
      
      // Update in database
      await this.db.putItem('messages', message);
    } catch (e) {
      console.error('Failed to re-encrypt message:', e);
    }
  }
}

// 4. Update to new key in database and state
this.state.currentRoomKey = importedNewKey;

// 7. Notify all users
this.tabSync.sendSyncMessage('keyRegenerated', { roomId });

// 8. Show new key to owner
this.showInviteModal(roomId, newKey);

this.showNotification('All messages re-encrypted with new key. Previous keys are now invalid.');
  } catch (error) {
console.error('Error regenerating room key:', error);
this.showNotification('Failed to regenerate key', 'error');
  }
}
  async processIncomingMessage(message) {
    if (!message || !message.type) return;
    switch (message.type) {
      case 'roomList':
        this.processRoomList(message.rooms);
        break;
      case 'message':
      case 'messageHistory':
        await this.processMessage(message);
        break;
      case 'presence':
        this.processPresence(message);
        break;
      case 'typing':
        this.processTyping(message);
        break;
      case 'keyRegenerated':
        if (this.state.currentRoom === message.roomId) {
          // Clear any cached key
          this.state.currentRoomKey = null;
          await EncryptionService.removeUserRoomKey(this.state.currentUser, message.roomId);
          
          // Force key re-entry if in this room
          if (this.state.rooms[message.roomId]?.isPrivate) {
            this.showKeyEntryModal(message.roomId);
            this.showNotification('This room has a new encryption key. Please enter it to continue.', 'warning');
          }
        }
        break;
      case 'roomDelete':
        this.syncRoomDelete(message.roomId);
        break;
    }
  }
  processRoomList(rooms) {
    if (!rooms || !Array.isArray(rooms)) return;
    rooms.forEach(room => {
      if (!this.state.rooms[room.id]) {
        this.state.rooms[room.id] = room;
        this.db.putItem('rooms', room);
      }
    });
    this.renderRooms();
  }
  async processMessage(message) {
    if (!message.roomId || !this.state.rooms[message.roomId]) return;
    const existingMessage = this.state.messages[message.roomId]?.find(m => m.id === message.id);
    if (existingMessage) {
      if (existingMessage.status === 'pending' && message.status === 'sent') {
        existingMessage.status = 'sent';
        await this.db.putItem('messages', existingMessage);
      }
      return;
    }
    if (!this.state.messages[message.roomId]) {
      this.state.messages[message.roomId] = [];
    }
    this.state.messages[message.roomId].push(message);
    await this.db.putItem('messages', message);
    this.state.messages[message.roomId].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    if (this.state.currentRoom === message.roomId) {
      await this.renderMessages();
    }
  }
  processPresence(message) {
    if (!message.users || !Array.isArray(message.users)) return;
    if (message.action === 'online') {
      message.users.forEach(user => {
        if (!this.state.onlineUsers.includes(user)) {
          this.state.onlineUsers.push(user);
        }
      });
    } else if (message.action === 'offline') {
      this.state.onlineUsers = this.state.onlineUsers.filter(user => !message.users.includes(user));
    }
    this.updateOnlineUsers();
  }
  processTyping(message) {
    if (!message.roomId || !message.user) return;
    if (message.isTyping) {
      if (!this.state.typingUsers[message.roomId]) {
        this.state.typingUsers[message.roomId] = new Set();
      }
      this.state.typingUsers[message.roomId].add(message.user);
    } else {
      if (this.state.typingUsers[message.roomId]) {
        this.state.typingUsers[message.roomId].delete(message.user);
      }
    }
    this.updateTypingIndicators();
  }
  handleResize() {
    if (window.innerWidth < 768) {
      this.dom.sidebar.classList.add('w-full');
    } else {
      this.dom.sidebar.classList.remove('w-full');
    }
  }
  async openPrivateChatWith(username) {
    const me = this.state.currentUser;
    if (username === me) return;
    const existing = Object.values(this.state.rooms).find(room =>
      room.isPrivate && room.name.startsWith('Private: ') &&
      this.state.roomMembers[room.id]?.includes(me) &&
      this.state.roomMembers[room.id]?.includes(username));
    if (existing) return this.selectRoom(existing.id);
    const roomId = await this.createRoom(`Private: ${me} & ${username}`, true);
    if (!roomId) return;
    this.state.roomMembers[roomId].push(username);
    await this.db.putItem('roomMembers', { roomId, users: this.state.roomMembers[roomId] });
    this.showNotification(`Private chat created with ${username}`);
  }
}
document.addEventListener('DOMContentLoaded', () => {
  new SecureChat();
});
