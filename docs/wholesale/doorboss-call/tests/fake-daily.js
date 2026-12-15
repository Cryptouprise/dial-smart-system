/* Fake daily-js for the Playwright test (12/15, Chief crew (present)). NO network. Two browser pages (rep + homeowner, separate contexts) are joined by a relay:
   page -> window.__fdOut(msg) (a Playwright binding) -> the test -> other page window.__fdIn(msg). Video tracks cannot cross contexts, so each side PAINTS the
   other person's video locally (a labelled colored box from a canvas), and a screen share is painted as a wide fake desktop window. */
(function () {
  const rnd = () => Math.random().toString(16).slice(2, 10);
  function canvasTrack(label, color, w, h) {
    const c = document.createElement('canvas'); c.width = w || 640; c.height = h || 360; const x = c.getContext('2d'); let t = 0;
    const draw = () => { t++; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height); x.fillStyle = 'rgba(255,255,255,.18)'; x.beginPath(); x.arc(c.width / 2, c.height * 0.42, c.height * 0.2, 0, 7); x.fill(); x.fillRect(c.width * 0.3, c.height * 0.66, c.width * 0.4, c.height * 0.4);
      x.fillStyle = '#fff'; x.font = 'bold ' + Math.round(c.height / 9) + 'px Arial'; x.textAlign = 'center'; x.fillText(label, c.width / 2, c.height * 0.92); x.font = Math.round(c.height / 18) + 'px Arial'; x.fillText('video ' + (t % 10), c.width / 2, c.height * 0.12); };
    draw(); setInterval(draw, 200); return c.captureStream(5).getVideoTracks()[0];
  }
  function screenTrack() {
    const c = document.createElement('canvas'); c.width = 1440; c.height = 900; const x = c.getContext('2d');
    const draw = () => { x.fillStyle = '#e9edf2'; x.fillRect(0, 0, 1440, 900); x.fillStyle = '#1f2d3d'; x.fillRect(0, 0, 1440, 56); x.fillStyle = '#fff'; x.font = 'bold 26px Arial'; x.fillText("Rep's desktop window (screen share)", 24, 38);
      x.fillStyle = '#0e1620'; x.font = 'bold 64px Arial'; x.fillText('Solar contract review', 80, 200); x.font = '30px Arial'; x.fillStyle = '#33414e'; ['Small desktop text is hard to read on a phone', 'Pinch to zoom on the homeowner side', 'Fit to width: no shrinking by the rep'].forEach((l, i) => x.fillText('• ' + l, 100, 300 + i * 60));
      x.fillStyle = '#f05a1a'; x.fillRect(80, 520, 600, 260); x.fillStyle = '#fff'; x.font = 'bold 44px Arial'; x.fillText('$289 / month', 120, 670); };
    draw(); setInterval(draw, 300); return c.captureStream(5).getVideoTracks()[0];
  }
  const ALL = [];
  window.__fdIn = function (m) { for (const c of ALL) c._recv(m); };
  class FakeCall {
    constructor() { this.h = {}; this.remotes = {}; this.me = null; this.joined = false; ALL.push(this); }
    on(n, f) { (this.h[n] = this.h[n] || []).push(f); return this; }
    off() { return this; }
    _emit(n, e) { (this.h[n] || []).forEach(f => { try { f(Object.assign({ action: n }, e || {})); } catch (x) { console.error(x); } }); }
    _out(m) { try { window.__fdOut(Object.assign({ from: this.me && this.me.session_id }, m)); } catch (e) {} }
    async join(o) {
      const name = o.userName || (/rep/.test(o.token || '') ? 'Rep' : (window.__fakeName || (window.parent !== window ? 'Chase Fowler' : 'Homeowner')));
      this.me = { session_id: rnd(), local: true, user_name: name, tracks: {} }; this.joined = true; this.room = o.url;
      await new Promise(r => setTimeout(r, 150));
      this._out({ type: 'join', p: { session_id: this.me.session_id, user_name: name } });
      if (!o.startVideoOff && !localStorage.getItem('fakeDenyCam')) { const t = canvasTrack('YOU', '#36506b', 360, 480); this.me.tracks.video = { persistentTrack: t }; setTimeout(() => this._emit('track-started', { participant: this.me, track: t }), 50); }
      if (localStorage.getItem('fakeDenyCam')) setTimeout(() => this._emit('camera-error', { errorMsg: { errorMsg: 'NotAllowedError' } }), 120);
      setTimeout(() => this._emit('joined-meeting', { participants: this.participants() }), 10);
      return this.participants();
    }
    _addRemote(p, ack) {
      if (this.remotes[p.session_id]) return; const r = { session_id: p.session_id, user_name: p.user_name, local: false, tracks: {} }; this.remotes[p.session_id] = r;
      this._emit('participant-joined', { participant: r });
      const isRep = !/homeowner/i.test(p.user_name || ''); const t = canvasTrack(isRep ? (p.user_name || 'Rep') + ' (rep camera)' : 'Homeowner camera', isRep ? '#c4561f' : '#2f6fb3', 640, 360);
      r.tracks.video = { persistentTrack: t }; setTimeout(() => this._emit('track-started', { participant: r, track: t }), 60);
      if (p.screen) this._remoteScreen(r, true);
      if (ack) this._out({ type: 'ack', p: { session_id: this.me.session_id, user_name: this.me.user_name, screen: !!this.sharing } });
    }
    _remoteScreen(r, on) {
      if (on) { const t = screenTrack(); r.tracks.screenVideo = { persistentTrack: t }; this._emit('track-started', { participant: r, track: t }); }
      else if (r.tracks.screenVideo) { const t = r.tracks.screenVideo.persistentTrack; delete r.tracks.screenVideo; this._emit('track-stopped', { participant: r, track: t }); }
    }
    _recv(m) {
      if (!this.joined || !m || m.from === (this.me && this.me.session_id)) return;
      if (m.type === 'join') this._addRemote(m.p, true);
      else if (m.type === 'ack') this._addRemote(m.p, false);
      else if (m.type === 'app') { if (!m.to || m.to === '*' || m.to === this.me.session_id) this._emit('app-message', { data: m.data, fromId: m.from }); }
      else if (m.type === 'screen') { const r = this.remotes[m.from]; if (r) this._remoteScreen(r, m.on); }
      else if (m.type === 'leave') { const r = this.remotes[m.from]; if (r) { delete this.remotes[m.from]; this._emit('participant-left', { participant: r }); } }
    }
    participants() { const o = { local: this.me }; for (const k in this.remotes) o[k] = this.remotes[k]; return o; }
    sendAppMessage(data, to) { if (!this.joined) throw new Error('not joined'); window.__fakeSent = (window.__fakeSent || 0) + 1; this._out({ type: 'app', data, to: to || '*' }); }
    setLocalAudio() {} setLocalVideo() {}
    startTranscription() {} stopTranscription() {} startRecording() {} stopRecording() {}
    async startScreenShare() { this.sharing = true; this._out({ type: 'screen', on: true }); setTimeout(() => this._emit('local-screen-share-started', {}), 30); }
    async stopScreenShare() { this.sharing = false; this._out({ type: 'screen', on: false }); setTimeout(() => this._emit('local-screen-share-stopped', {}), 30); }
    async leave() { if (!this.joined) return; this.joined = false; this._out({ type: 'leave' }); this._emit('left-meeting', {}); }
    destroy() {}
  }
  window.Daily = { createCallObject: () => new FakeCall(), version: () => 'fake' };
})();
