const $ = id => document.getElementById(id);

// Opening a dialog never starts the microphone or sends text to a voice.
export function initSpeech(getText, useTranscript) {
  const synth = window.speechSynthesis, voiceDialog = $('voice-dialog');
  let voices = [], utterance;
  function stopVoice() {
    if (utterance) {
      utterance = null;
      synth.cancel();
    }
    $('pause').disabled = true;
    $('voice-state').textContent = '';
  }
  function updateVoices() {
    const list = $('voice'), selected = voices[list.selectedIndex]?.voiceURI;
    voices = (synth?.getVoices() ?? []).filter(v => /^vi(?:[-_]|$)/i.test(v.lang))
      .sort((a, b) => Number(b.localService) - Number(a.localService));
    list.replaceChildren(...voices.map(v =>
      new Option(v.name + (v.localService ? ' · trên máy' : ' · trực tuyến'), v.voiceURI)));
    if (voices.some(v => v.voiceURI === selected)) list.value = selected;
    list.disabled = $('play').disabled = !voices.length;
    if (!voices.length) {
      list.add(new Option('Chưa có giọng tiếng Việt'));
      $('voice-state').textContent = 'Thêm giọng tiếng Việt trong cài đặt thiết bị hoặc dùng Piper.';
    } else if (!utterance) $('voice-state').textContent = '';
  }
  $('say').onclick = () => {
    voiceDialog.showModal();
    updateVoices();
  };
  synth?.addEventListener('voiceschanged', updateVoices);
  $('play').onclick = () => {
    const voice = voices[$('voice').selectedIndex];
    if (!voice) return;
    stopVoice();
    const msg = new SpeechSynthesisUtterance(getText());
    msg.voice = voice;
    msg.lang = voice.lang;
    utterance = msg;
    $('pause').disabled = false;
    msg.onend = () => { if (utterance === msg) stopVoice(); };
    msg.onerror = () => {
      if (utterance !== msg) return;
      stopVoice();
      $('voice-state').textContent = 'Không phát được. Thử giọng khác hoặc đoạn ngắn hơn.';
    };
    $('voice-state').textContent = 'Đang đọc…';
    synth.speak(msg);
  };
  $('pause').onclick = stopVoice;
  voiceDialog.onclose = stopVoice;

  const micDialog = $('mic-dialog');
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  const record = $('record'), stop = $('stop'), transcript = $('transcript');
  const status = $('mic-state'), apply = $('apply-speech');
  let current;
  function cancelMic() {
    const r = current;
    current = null;
    r?.abort();
    record.disabled = !Recognition;
    stop.hidden = true;
  }
  function reset() {
    cancelMic();
    transcript.textContent = '';
    apply.hidden = transcript.hidden = true;
    status.textContent = Recognition ? '' : 'Trình duyệt này chưa hỗ trợ nhận dạng giọng nói.';
  }
  $('dictate').onclick = () => { reset(); micDialog.showModal(); };
  record.onclick = () => {
    reset();
    const r = new Recognition();
    r.lang = 'vi-VN';
    r.continuous = false;
    r.interimResults = false;
    current = r;
    record.disabled = true;
    stop.hidden = false;
    status.textContent = 'Đang chờ lời nói…';
    let failed = false;
    r.onresult = event => {
      if (r !== current || !micDialog.open) return;
      transcript.textContent = Array.from(event.results, result => result[0].transcript).join(' ');
      apply.hidden = transcript.hidden = false;
      status.textContent = 'Kiểm tra trước khi dùng bản chép.';
    };
    r.onerror = ({ error }) => {
      if (r !== current) return;
      failed = true;
      status.textContent = error === 'not-allowed' ? 'Chưa được cấp quyền dùng mic.' :
        'Không nhận dạng được. Kiểm tra mic, dịch vụ giọng nói và kết nối mạng.';
    };
    r.onend = () => {
      if (r !== current) return;
      current = null;
      if (!failed && transcript.hidden) status.textContent = 'Chưa nhận được lời nói.';
      cancelMic();
    };
    try { r.start(); } catch {
      cancelMic();
      status.textContent = 'Không bật được mic trên thiết bị này.';
    }
  };
  stop.onclick = () => current?.stop();
  micDialog.onclose = reset;
  apply.onclick = () => {
    useTranscript(transcript.textContent);
    micDialog.close();
  };
  window.addEventListener('pagehide', () => { stopVoice(); cancelMic(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && current) {
      cancelMic();
      status.textContent = 'Đã dừng mic khi rời trang.';
    }
  });
}
