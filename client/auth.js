import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut } from "firebase/auth";
import { getFirestore, doc, getDoc, setDoc } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyApwAUuSCDLM1KxRrEspctSffpHiTG_x5c",
  authDomain: "pushupslayer.firebaseapp.com",
  projectId: "pushupslayer",
  storageBucket: "pushupslayer.firebasestorage.app",
  messagingSenderId: "990769642164",
  appId: "1:990769642164:web:820f6dbc6cebef70a135e1",
  measurementId: "G-J0X6VXP3T3"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export class AuthManager {
  constructor(game) {
    this.game = game;
    this.user = null;
    this.playerData = null;
    this.mode = 'login'; // 'login' or 'register'
    this._initUI();
    this._listenAuth();
  }

  _initUI() {
    this.modal = document.getElementById('auth-modal');
    this.title = document.getElementById('auth-title');
    this.emailInput = document.getElementById('auth-email');
    this.passInput = document.getElementById('auth-pass');
    this.nameInput = document.getElementById('auth-name');
    this.submitBtn = document.getElementById('auth-submit');
    this.statusText = document.getElementById('auth-status');
    this.tabLogin = document.getElementById('tab-login');
    this.tabRegister = document.getElementById('tab-register');
    this.logoutBtn = document.getElementById('logout-btn');

    this.tabLogin.addEventListener('click', () => this.switchMode('login'));
    this.tabRegister.addEventListener('click', () => this.switchMode('register'));
    this.submitBtn.addEventListener('click', () => this.handleSubmit());
    
    if (this.logoutBtn) {
        this.logoutBtn.addEventListener('click', () => {
            signOut(auth).then(() => {
                window.location.reload();
            });
        });
    }
  }

  switchMode(mode) {
    this.mode = mode;
    this.statusText.textContent = "";
    if (mode === 'login') {
        this.title.textContent = "Login";
        this.nameInput.style.display = "none";
        this.submitBtn.textContent = "Login";
        this.tabLogin.style.background = "#ffd93d";
        this.tabLogin.style.color = "black";
        this.tabRegister.style.background = "#555";
        this.tabRegister.style.color = "white";
    } else {
        this.title.textContent = "Register";
        this.nameInput.style.display = "block";
        this.submitBtn.textContent = "Register";
        this.tabRegister.style.background = "#ffd93d";
        this.tabRegister.style.color = "black";
        this.tabLogin.style.background = "#555";
        this.tabLogin.style.color = "white";
    }
  }

  _listenAuth() {
    onAuthStateChanged(auth, async (user) => {
      if (user) {
        this.user = user;
        await this._fetchUserData();
      } else {
        this.modal.classList.remove('hidden');
      }
    });
  }

  async _fetchUserData() {
    this.statusText.textContent = "Loading profile...";
    try {
      const userRef = doc(db, "users", this.user.uid);
      const docSnap = await getDoc(userRef);

      if (docSnap.exists()) {
        this.playerData = docSnap.data();
        if (this.playerData.displayName) {
           this._startGame(this.playerData.displayName);
        } else {
           // Should not happen with new register flow, but fallback
           this.statusText.textContent = "Profile missing display name. Contact support.";
        }
      } else {
         this.statusText.textContent = "Profile not found.";
      }
    } catch (err) {
      console.error(err);
      this.statusText.textContent = "Failed to load profile.";
    }
  }

  // Same formula as PushUpSlayer — accounts are shared across both games!
  _toEmail(username) {
    return username.toLowerCase().replace(/[^a-z0-9]/g, '') + "@pushupslayer.local";
  }

  async handleSubmit() {
    const username = this.emailInput.value.toLowerCase().trim();
    const pass = this.passInput.value.trim();
    
    if (!username || username.length < 3) {
        this.statusText.textContent = "Username must be at least 3 characters.";
        return;
    }
    if (!/^[a-z0-9_a-zA-Z]+$/.test(username)) {
        this.statusText.textContent = "Username can only contain letters and numbers.";
        return;
    }
    if (!pass || pass.length < 6) {
        this.statusText.textContent = "Password must be at least 6 characters.";
        return;
    }

    this.submitBtn.disabled = true;
    const fakeEmail = this._toEmail(username);

    try {
        if (this.mode === 'login') {
            this.statusText.textContent = "Logging in...";
            await signInWithEmailAndPassword(auth, fakeEmail, pass);
            // onAuthStateChanged will handle the rest
        } else {
            const name = this.nameInput.value.trim();
            if (!name || name.length < 3) {
                this.statusText.textContent = "Display name must be at least 3 characters.";
                this.submitBtn.disabled = false;
                return;
            }
            this.statusText.textContent = "Registering...";
            const userCred = await createUserWithEmailAndPassword(auth, fakeEmail, pass);
            
            // Create user profile
            const userRef = doc(db, "users", userCred.user.uid);
            await setDoc(userRef, {
                username: username,
                displayName: name,
                hasChangedName: true,
                createdAt: Date.now(),
                lastSeen: Date.now()
            });
            // onAuthStateChanged will handle the rest
        }
    } catch (err) {
        // Convert Firebase error messages to user-friendly ones
        const msg = err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential'
            ? "Wrong username or password."
            : err.code === 'auth/email-already-in-use'
            ? "Username already taken."
            : err.message;
        this.statusText.textContent = msg;
        this.submitBtn.disabled = false;
    }
  }

  _startGame(displayName) {
    this.modal.classList.add('hidden');
    // We only connect to the game server AFTER auth is complete
    this.game.network.connect(this.user.uid, displayName);
  }
}
