export class UI {
  constructor(game) {
    this.game = game;
    this.$playerName   = document.getElementById('player-name');
    this.$placeBar     = document.getElementById('place-bar');
    this.$placeText    = document.getElementById('place-text');
    this.$destroyBar   = document.getElementById('destroy-bar');
    this.$destroyText  = document.getElementById('destroy-text');
    this.$lbList       = document.getElementById('leaderboard-list');
    this.$tooltip      = document.getElementById('tooltip');
    this.$ttOwner      = document.getElementById('tt-owner');
    this.$ttAge        = document.getElementById('tt-age');
    this.$toast        = document.getElementById('toast');
    this.$colorPicker  = document.getElementById('block-color');
    
    // Help Modal
    const helpBtn = document.getElementById('help-btn');
    const helpModal = document.getElementById('help-modal');
    const helpClose = document.getElementById('help-close');
    
    helpBtn.onclick = () => helpModal.classList.remove('hidden');
    helpClose.onclick = () => helpModal.classList.add('hidden');
    helpModal.onclick = (e) => { if (e.target === helpModal) helpModal.classList.add('hidden'); }

    // Settings Modal
    const settingsBtn = document.getElementById('settings-btn');
    const settingsModal = document.getElementById('settings-modal');
    const settingsClose = document.getElementById('settings-close');
    const sensSlider = document.getElementById('sens-slider');
    const sensVal = document.getElementById('sens-val');

    settingsBtn.onclick = () => settingsModal.classList.remove('hidden');
    settingsClose.onclick = () => settingsModal.classList.add('hidden');
    settingsModal.onclick = (e) => { if (e.target === settingsModal) settingsModal.classList.add('hidden'); }

    sensSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value).toFixed(1);
        sensVal.textContent = val;
        if (this.game.controls) {
            this.game.controls.pointerSpeed = parseFloat(val);
        }
    });

    const rdSlider = document.getElementById('rd-slider');
    const rdVal = document.getElementById('rd-val');
    rdSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        rdVal.textContent = val;
        // Control render distance via scene fog (safe, doesn't break raycasting)
        if (this.game.scene && this.game.scene.fog) {
            this.game.scene.fog.near = val * 0.6;
            this.game.scene.fog.far  = val;
        }
    });

    this._toastTimer = null;
    
    this.$colorPicker.addEventListener('change', (e) => {
        this.game.selectedColor = e.target.value;
    });
  }

  setPlayer(name) {
    this.$playerName.textContent = name;
  }

  updateCooldowns() {
    if (!this.$placeBar || !this.$destroyBar) return;
    
    const now = Date.now();
    const placeElapsed = now - (this.game.lastPlaceTime ?? 0);
    const placePct     = Math.min(1, placeElapsed / (this.game.placeCooldownMs || 1));
    this.$placeBar.style.width = `${placePct * 100}%`;
    this.$placeText.textContent = placePct >= 1 ? 'Ready' : `${Math.ceil((this.game.placeCooldownMs - placeElapsed) / 1000)}s`;

    const destroyElapsed = now - (this.game.lastDestroyTime ?? 0);
    const destroyPct     = Math.min(1, destroyElapsed / (this.game.destroyCooldownMs || 1));
    this.$destroyBar.style.width = `${destroyPct * 100}%`;
    this.$destroyText.textContent = destroyPct >= 1 ? 'Ready' : `${Math.ceil((this.game.destroyCooldownMs - destroyElapsed) / 1000)}s`;
  }

  showTooltip(block, ownerName) {
    const ageMs    = Date.now() - block.placedAt;
    const ageStr   = this._formatAge(ageMs);
    const hardened = ageMs >= 30 * 60 * 1000;

    this.$ttOwner.textContent = `👤 ${ownerName ?? block.playerName ?? block.playerId?.slice(0, 8)} ${hardened ? '(🪨 Hardened)' : ''} ${block.cracked ? '⚡ Cracked' : ''}`;
    this.$ttAge.textContent   = `🕐 ${ageStr} old`;
    this.$tooltip.classList.remove('hidden');
  }

  hideTooltip() {
    this.$tooltip.classList.add('hidden');
  }

  _formatAge(ms) {
    const s = Math.floor(ms / 1000);
    if (s < 60)   return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60)   return `${m}m ${s % 60}s`;
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }

  updateLeaderboard(entries) {
    if (!entries?.length) {
      this.$lbList.innerHTML = '<em style="color:#555">—</em>';
      return;
    }
    this.$lbList.innerHTML = entries.map((e, i) => `
      <div class="lb-row">
        <span class="lb-rank">${i + 1}.</span>
        <span class="lb-name">${this._escHtml(e.playerName ?? e.playerId?.slice(0, 12) ?? '?')}</span>
        <span class="lb-count">${e.count}</span>
      </div>
    `).join('');
  }

  toast(msg, durationMs = 2500) {
    this.$toast.textContent = msg;
    this.$toast.classList.remove('hidden');
    this.$toast.style.opacity = '1';

    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.$toast.style.opacity = '0';
      setTimeout(() => this.$toast.classList.add('hidden'), 400);
    }, durationMs);
  }

  _escHtml(str) {
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
}
