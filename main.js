document.addEventListener("DOMContentLoaded", function () {

  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  const limiter = audioCtx.createDynamicsCompressor();
  limiter.threshold.value = -1;
  limiter.knee.value      = 0;
  limiter.ratio.value     = 20;
  limiter.attack.value    = 0.001;
  limiter.release.value   = 0.1;
  limiter.connect(audioCtx.destination);

  const globalGain = audioCtx.createGain();
  globalGain.connect(limiter);

  const keyboardFrequencyMap = {
    '90':261.625565,'83':277.182630,'88':293.664767,'68':311.126983,
    '67':329.627556,'86':349.228231,'71':369.994422,'66':391.995435,
    '72':415.304697,'78':440.000000,'74':466.163761,'77':493.883301,
    '81':523.251130,'50':554.365261,'87':587.329535,'51':622.253967,
    '69':659.255113,'82':698.456462,'53':739.988845,'84':783.990871,
    '54':830.609395,'89':880.000000,'55':932.327523,'85':987.766602,
  };

  const noteColorMap = {
    '90':'#FF6B6B','83':'#FF8E53','88':'#FFA500','68':'#FFD93D',
    '67':'#FFEB3B','86':'#C6FF00','71':'#4CAF50','66':'#00BCD4',
    '72':'#2196F3','78':'#3F51B5','74':'#9C27B0','77':'#E91E63',
    '81':'#FF1744','50':'#FF6E40','87':'#FF9100','51':'#FFEA00',
    '69':'#AEEA00','82':'#64DD17','53':'#00E676','84':'#1DE9B6',
    '54':'#00B0FF','89':'#2979FF','55':'#D500F9','85':'#F50057',
  };

  let currentMode = 'additive';

  let ATTACK  = 0.02;
  let DECAY   = 0.1;
  let SUSTAIN = 0.6;
  let RELEASE = 0.25;

  let addPartials = 6;
  let addRolloff  = 0.6;
  let addWave     = 'sine';

  let amFreq  = 4;
  let amDepth = 0.8;
  let amWave  = 'sawtooth';

  let fmRatio = 2.0;
  let fmIndex = 5.0;
  let fmWave  = 'sine';

  let lfoTarget = 'pitch';
  let lfoRate   = 5;
  let lfoDepth  = 0.4;
  let lfoWave   = 'sine';

  function bindRange(id, lblId, decimals, cb) {
    const el  = document.getElementById(id);
    const lbl = document.getElementById(lblId);
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      lbl.textContent = v.toFixed(decimals);
      cb(v);
    });
  }

  bindRange('ctrl-attack',  'lbl-attack',  3, v => ATTACK  = v);
  bindRange('ctrl-decay',   'lbl-decay',   3, v => DECAY   = v);
  bindRange('ctrl-sustain', 'lbl-sustain', 2, v => SUSTAIN = v);
  bindRange('ctrl-release', 'lbl-release', 2, v => RELEASE = v);
  bindRange('ctrl-master',  'lbl-master',  2, v => globalGain.gain.setTargetAtTime(v, audioCtx.currentTime, 0.01));

  bindRange('ctrl-partials', 'lbl-partials', 0, v => addPartials = v);
  bindRange('ctrl-rolloff',  'lbl-rolloff',  2, v => addRolloff  = v);
  document.getElementById('ctrl-add-wave').addEventListener('change', e => addWave = e.target.value);

  bindRange('ctrl-am-freq',  'lbl-am-freq',  1, v => amFreq  = v);
  bindRange('ctrl-am-depth', 'lbl-am-depth', 2, v => amDepth = v);
  document.getElementById('ctrl-am-wave').addEventListener('change', e => amWave = e.target.value);

  bindRange('ctrl-fm-ratio', 'lbl-fm-ratio', 1, v => fmRatio = v);
  bindRange('ctrl-fm-index', 'lbl-fm-index', 1, v => fmIndex = v);
  document.getElementById('ctrl-fm-wave').addEventListener('change', e => fmWave = e.target.value);

  document.getElementById('ctrl-lfo-target').addEventListener('change', e => lfoTarget = e.target.value);
  bindRange('ctrl-lfo-rate',  'lbl-lfo-rate',  2, v => lfoRate  = v);
  bindRange('ctrl-lfo-depth', 'lbl-lfo-depth', 2, v => lfoDepth = v);
  document.getElementById('ctrl-lfo-wave').addEventListener('change', e => lfoWave = e.target.value);

  globalGain.gain.setValueAtTime(0.8, audioCtx.currentTime);

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.mode;

      ['additive','am','fm'].forEach(m => {
        const card = document.getElementById('card-' + m);
        card.classList.toggle('visible', m === currentMode);
      });
    });
  });

  const activeNotes = {};

  window.addEventListener('keydown', e => {
    if (e.repeat) return;
    handleNoteOn((e.which || e.keyCode).toString());
  });
  window.addEventListener('keyup', e => {
    handleNoteOff((e.which || e.keyCode).toString());
  });

  document.querySelectorAll('.key').forEach(keyEl => {
    const k = keyEl.dataset.key;
    keyEl.addEventListener('mousedown', () => handleNoteOn(k));
    keyEl.addEventListener('mouseup',   () => handleNoteOff(k));
    keyEl.addEventListener('mouseleave', () => { if (activeNotes[k]) handleNoteOff(k); });
    keyEl.addEventListener('touchstart', e => { e.preventDefault(); handleNoteOn(k); }, {passive:false});
    keyEl.addEventListener('touchend',   e => { e.preventDefault(); handleNoteOff(k); }, {passive:false});
  });

  function handleNoteOn(key) {
    if (!keyboardFrequencyMap[key] || activeNotes[key]) return;
    audioCtx.resume();  // unlock on first gesture
    highlightKey(key, true);
    activeNotes[key] = buildVoice(key, keyboardFrequencyMap[key]);
    rebalanceGains();
    updateBackground();
  }

  function handleNoteOff(key) {
    if (!keyboardFrequencyMap[key] || !activeNotes[key]) return;
    highlightKey(key, false);
    releaseVoice(activeNotes[key]);
    delete activeNotes[key];
    rebalanceGains();
    updateBackground();
  }


  function buildVoice(key, freq) {
    const outputGain = audioCtx.createGain();
    applyAttackDecay(outputGain);
    outputGain.connect(globalGain);

    let oscillators = [];
    let lfoNodes    = [];

    if (currentMode === 'additive') {
      for (let i = 1; i <= addPartials; i++) {
        const osc  = audioCtx.createOscillator();
        const pGain = audioCtx.createGain();
        osc.type = addWave;
        osc.frequency.value = freq * i;
        pGain.gain.value = (1 / Math.pow(i, addRolloff)) / addPartials;
        osc.connect(pGain);
        pGain.connect(outputGain);
        osc.start();
        oscillators.push(osc);
      }
    } else if (currentMode === 'am') {
      const carrier = audioCtx.createOscillator();
      carrier.type = amWave;
      carrier.frequency.value = freq;

      const modOsc   = audioCtx.createOscillator();
      const modGain  = audioCtx.createGain();
      const dcOffset = audioCtx.createConstantSource();  // keeps carrier audible
      const amGain   = audioCtx.createGain();            // sum node

      modOsc.type = 'sine';
      modOsc.frequency.value = amFreq;
      modGain.gain.value = amDepth * 0.5;   // depth
      dcOffset.offset.value = 1 - amDepth * 0.5; 

      modOsc.connect(modGain);
      modGain.connect(amGain.gain);
      dcOffset.connect(amGain.gain);

      carrier.connect(amGain);
      amGain.connect(outputGain);

      carrier.start();
      modOsc.start();
      dcOffset.start();

      oscillators.push(carrier, modOsc);
      lfoNodes.push(dcOffset);
    } else {
      const carrier    = audioCtx.createOscillator();
      const modOsc     = audioCtx.createOscillator();
      const modGainNode = audioCtx.createGain();

      carrier.type = fmWave;
      carrier.frequency.value = freq;

      modOsc.type = 'sine';
      modOsc.frequency.value = freq * fmRatio;
      modGainNode.gain.value = freq * fmIndex;  // deviation in Hz

      modOsc.connect(modGainNode);
      modGainNode.connect(carrier.frequency);  // FM!

      carrier.connect(outputGain);
      modOsc.start();
      carrier.start();
      oscillators.push(carrier, modOsc);
    }

    const lfo     = audioCtx.createOscillator();
    const lfoGain = audioCtx.createGain();
    lfo.type = lfoWave;
    lfo.frequency.value = lfoRate;

    if (lfoTarget === 'pitch') {
      lfoGain.gain.value = freq * lfoDepth * 0.05; // ±5% of pitch
      oscillators.forEach(osc => {
        if (osc.frequency) lfoGain.connect(osc.frequency);
      });
    } else if (lfoTarget === 'gain') {
      lfoGain.gain.value = lfoDepth;
      lfoGain.connect(outputGain.gain);
    } else {
      lfoGain.gain.value = lfoDepth * 50;
      const modOscInVoice = oscillators.find((o,i) => i > 0);
      if (modOscInVoice && modOscInVoice.frequency) {
        lfoGain.connect(modOscInVoice.frequency);
      } else if (oscillators[0] && oscillators[0].frequency) {
        lfoGain.connect(oscillators[0].frequency);
      }
    }

    lfo.connect(lfoGain);
    lfo.start();

    return { outputGain, oscillators, lfoNodes, lfo, lfoGain };
  }

  function applyAttackDecay(gainNode) {
    const t = audioCtx.currentTime;
    gainNode.gain.cancelScheduledValues(t);
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(1.0, t + ATTACK);
    gainNode.gain.exponentialRampToValueAtTime(SUSTAIN, t + ATTACK + DECAY);
  }

  function releaseVoice({ outputGain, oscillators, lfoNodes, lfo, lfoGain }) {
    const t = audioCtx.currentTime;
    outputGain.gain.cancelScheduledValues(t);
    outputGain.gain.setValueAtTime(outputGain.gain.value, t);
    outputGain.gain.linearRampToValueAtTime(0.0001, t + RELEASE);

    const stopAt = t + RELEASE + 0.05;
    oscillators.forEach(osc => { try { osc.stop(stopAt); } catch(e){} });
    lfoNodes.forEach(n  => { try { n.stop(stopAt); } catch(e){} });
    try { lfo.stop(stopAt); } catch(e){}
  }

  function rebalanceGains() {
    const n = Object.keys(activeNotes).length;
    if (n === 0) return;
    const perNote = SUSTAIN / Math.sqrt(n); 
    Object.values(activeNotes).forEach(({ outputGain }) => {
      outputGain.gain.setTargetAtTime(perNote, audioCtx.currentTime, 0.01);
    });
  }

  function highlightKey(key, active) {
    const el = document.querySelector(`.key[data-key='${key}']`);
    if (el) el.classList.toggle('active', active);
  }

  function updateBackground() {
    const keys = Object.keys(activeNotes);
    if (keys.length === 0) {
      document.body.style.backgroundColor = '#2a2a2a';
    } else {
      const colors = keys.map(k => noteColorMap[k]).filter(Boolean);
      document.body.style.backgroundColor = blendColors(colors);
    }
  }

  function blendColors(colors) {
    let r=0, g=0, b=0;
    colors.forEach(c => {
      const rgb = hexToRgb(c);
      r += rgb.r; g += rgb.g; b += rgb.b;
    });
    const n = colors.length;
    return `rgb(${Math.round(r/n)},${Math.round(g/n)},${Math.round(b/n)})`;
  }

  function hexToRgb(hex) {
    const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return r ? { r:parseInt(r[1],16), g:parseInt(r[2],16), b:parseInt(r[3],16) } : {r:128,g:128,b:128};
  }

});