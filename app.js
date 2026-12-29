'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const listenButton = $('listenButton');
  const listenLabel = $('listenLabel');
  const listenSub = $('listenSub');
  const voiceStatus = $('voiceStatus');
  const heardText = $('heardText');
  const wakeHint = $('wakeHint');
  const commandInput = $('commandInput');
  const languageSelect = $('languageSelect');
  const conversation = $('conversation');
  const connectionState = $('connectionState');

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const state = {
    listening: false,
    awaitingCommand: false,
    speaking: false,
    recognition: null,
    restartTimer: null,
    lastResponse: '',
    lastHeard: '',
    restartAttempts: 0
  };

  function setConnection() {
    const online = navigator.onLine;
    connectionState.classList.toggle('online', online);
    connectionState.querySelector('span').textContent = online ? 'ONLINE' : 'OFFLINE';
  }
  window.addEventListener('online', setConnection);
  window.addEventListener('offline', setConnection);
  setConnection();

  function addMessage(role, message, sourceUrl) {
    const item = document.createElement('div');
    item.className = `message ${role === 'user' ? 'user-message' : 'assistant-message'}`;
    const tag = document.createElement('span');
    tag.className = 'message-tag';
    tag.textContent = role === 'user' ? 'YOU' : 'OKASHA';
    const text = document.createElement('p');
    text.textContent = String(message);
    item.append(tag, text);
    if (sourceUrl) {
      const link = document.createElement('a');
      link.className = 'source-link';
      link.href = sourceUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open source ↗';
      item.append(link);
    }
    conversation.append(item);
    conversation.scrollTop = conversation.scrollHeight;
  }

  function setListeningUI(active, statusText) {
    listenButton.classList.toggle('listening', active);
    listenLabel.textContent = active ? 'STOP LISTENING' : 'START LISTENING';
    listenSub.textContent = active ? 'Listening while this app stays open' : 'Microphone is off';
    voiceStatus.textContent = statusText || (active ? 'Listening for “Okasha”…' : 'Ready when you are');
    listenButton.setAttribute('aria-pressed', String(active));
  }

  function clearRestartTimer() {
    if (state.restartTimer) {
      clearTimeout(state.restartTimer);
      state.restartTimer = null;
    }
  }

  function restartRecognitionSoon() {
    clearRestartTimer();
    if (!state.listening || state.speaking || document.hidden || !state.recognition) return;
    state.restartTimer = setTimeout(() => {
      try {
        if (state.listening && !state.speaking && !document.hidden) state.recognition.start();
      } catch (error) {
        // Chrome can briefly report that the previous microphone session is still closing.
        state.restartAttempts += 1;
        if (state.restartAttempts < 5) restartRecognitionSoon();
        else {
          heardText.textContent = 'Voice input stopped. Tap Stop, then Start Listening to try again.';
          setListeningUI(false, 'Voice input stopped');
          state.listening = false;
        }
      }
    }, 650);
  }

  function startRecognition() {
    if (!SpeechRecognition) {
      addMessage('assistant', 'Voice recognition is not available in this browser. Open this app in the latest Google Chrome, or type your commands below.');
      setListeningUI(false, 'Voice input is not supported here');
      state.listening = false;
      return;
    }
    try {
      const rec = new SpeechRecognition();
      state.recognition = rec;
      rec.lang = languageSelect.value;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      rec.onstart = () => {
        state.restartAttempts = 0;
        setListeningUI(true, state.awaitingCommand ? 'Say your command now' : 'Listening for “Okasha”…');
        heardText.textContent = state.awaitingCommand ? 'I am listening for your command.' : 'Microphone is active. Say “Okasha”.';
      };

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = (event.results[i][0].transcript || '').trim();
          if (event.results[i].isFinal && transcript) {
            state.lastHeard = transcript;
            heardText.textContent = transcript;
            handleVoiceTranscript(transcript);
          } else if (transcript) {
            interim += transcript;
          }
        }
        if (interim && !state.awaitingCommand) heardText.textContent = interim;
      };

      rec.onerror = (event) => {
        const error = event.error || 'unknown';
        if (error === 'not-allowed' || error === 'service-not-allowed') {
          state.listening = false;
          state.awaitingCommand = false;
          setListeningUI(false, 'Microphone permission is blocked');
          heardText.textContent = 'Allow microphone access for this website in Chrome site settings, then try again.';
          return;
        }
        if (error === 'network') {
          heardText.textContent = 'Speech recognition needs a working connection or an available device speech service.';
        } else if (error !== 'no-speech' && error !== 'aborted') {
          heardText.textContent = `Voice input issue: ${error}. You can type a command instead.`;
        }
      };

      rec.onend = () => {
        if (state.listening && !state.speaking && !document.hidden) restartRecognitionSoon();
      };
      rec.start();
    } catch (error) {
      heardText.textContent = 'Could not start the microphone. Check Chrome microphone permission.';
      setListeningUI(false, 'Could not start voice input');
      state.listening = false;
    }
  }

  function stopListening(reason = 'Listening stopped') {
    state.listening = false;
    state.awaitingCommand = false;
    state.speaking = false;
    clearRestartTimer();
    if (state.recognition) {
      try { state.recognition.onend = null; state.recognition.stop(); } catch (_) { /* already stopped */ }
      state.recognition = null;
    }
    setListeningUI(false, reason);
    wakeHint.textContent = 'Tap Start Listening when you want Okasha to hear you.';
  }

  function startListening() {
    if (!SpeechRecognition) {
      startRecognition();
      return;
    }
    state.listening = true;
    state.awaitingCommand = false;
    wakeHint.textContent = 'Say “Okasha”, pause, then speak your command.';
    setListeningUI(true, 'Starting microphone…');
    startRecognition();
  }

  function speak(text) {
    state.lastResponse = text;
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return;
    try {
      if (state.recognition && state.listening) {
        state.speaking = true;
        clearRestartTimer();
        try { state.recognition.stop(); } catch (_) { /* ignore */ }
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = languageSelect.value;
      utterance.rate = 0.98;
      utterance.pitch = 1;
      const finish = () => {
        state.speaking = false;
        if (state.listening) restartRecognitionSoon();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
      // Safety restart in case the device speech engine doesn't send onend.
      setTimeout(finish, Math.max(4500, Math.min(18000, text.length * 75)));
    } catch (_) {
      state.speaking = false;
    }
  }

  function reply(text, sourceUrl) {
    addMessage('assistant', text, sourceUrl);
    speak(text);
  }

  function cleanCommand(value) {
    return String(value || '').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(please\s+)+/, '').replace(/^(okasha\s*)+/, '').trim();
  }

  function wakePhraseParts(transcript) {
    const original = String(transcript || '').trim();
    const lower = original.toLowerCase();
    const variants = ['hey okasha', 'hey akasha', 'hey akash', 'oh kasha', 'okay sha', 'okay asha', 'a kasha', 'uh kasha', 'okasha', 'akasha', 'okaysha'];
    for (const phrase of variants) {
      const index = lower.indexOf(phrase);
      if (index >= 0) return original.slice(index + phrase.length).trim().replace(/^[,\s]+/, '');
    }
    return null;
  }

  function handleVoiceTranscript(transcript) {
    if (!state.listening) return;
    if (state.awaitingCommand) {
      state.awaitingCommand = false;
      handleCommand(transcript, 'voice');
      return;
    }
    const afterWake = wakePhraseParts(transcript);
    if (afterWake !== null) {
      if (afterWake) handleCommand(afterWake, 'voice');
      else {
        state.awaitingCommand = true;
        voiceStatus.textContent = 'Go ahead — I am listening';
        wakeHint.textContent = 'Okasha heard. Now say your command.';
        reply('Yes?');
      }
    }
  }

  function openWeb(url) {
    // Navigating the installed web app lets Android hand verified links to matching apps.
    window.location.assign(url);
  }

  async function getBatteryAnswer() {
    if (!navigator.getBattery) {
      reply('Battery details are not available through this browser on your phone. You can check them in Android Settings.');
      return;
    }
    try {
      const battery = await navigator.getBattery();
      const percent = Math.round(battery.level * 100);
      const charging = battery.charging ? 'and charging' : 'and not charging';
      reply(`Your phone battery is at ${percent} percent ${charging}.`);
    } catch (_) {
      reply('I could not read battery information. Please check your phone status bar.');
    }
  }

  async function answerOnline(question) {
    if (!navigator.onLine) {
      reply('You are offline. Time, date, help, and typed basic commands still work. Connect to the internet for online answers.');
      return;
    }
    voiceStatus.textContent = 'Looking up an answer…';
    try {
      const queryUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(question)}&format=json&origin=*&srlimit=1`;
      const response = await fetch(queryUrl, {headers: {'Accept': 'application/json'}, signal: AbortSignal.timeout(9000)});
      if (!response.ok) throw new Error('Search request failed');
      const data = await response.json();
      const first = data?.query?.search?.[0];
      if (!first) throw new Error('No quick answer found');
      const title = first.title;
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
      const summaryResponse = await fetch(summaryUrl, {headers: {'Accept': 'application/json'}, signal: AbortSignal.timeout(9000)});
      if (!summaryResponse.ok) throw new Error('Summary not found');
      const summary = await summaryResponse.json();
      const extract = String(summary.extract || '').trim();
      if (!extract) throw new Error('Empty summary');
      const short = extract.length > 520 ? `${extract.slice(0, 517).trim()}…` : extract;
      const sentence = `Here is a quick result from Wikipedia about ${title}. ${short}`;
      reply(sentence, summary.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`);
    } catch (_) {
      const sentence = 'I could not find a quick reference answer. I am opening web search results for you.';
      reply(sentence);
      setTimeout(() => openWeb(`https://www.google.com/search?q=${encodeURIComponent(question)}`), 1300);
    } finally {
      if (state.listening) voiceStatus.textContent = 'Listening for “Okasha”…';
    }
  }

  async function handleCommand(raw, source = 'typed') {
    const command = cleanCommand(raw);
    if (!command) return;
    addMessage('user', raw);

    if (['hello', 'hi', 'hey', 'good morning', 'good afternoon', 'good evening'].includes(command)) {
      reply('Hello! Okasha’s Masterpiece mobile is ready. What would you like me to do?');
      return;
    }
    if (['help', 'what can you do', 'show commands', 'commands'].includes(command)) {
      reply('I can tell the time and date, report battery level when your browser allows it, open supported websites, search the web, and look up quick Wikipedia summaries. Try: open YouTube, search for planets, battery status, or what is photosynthesis.');
      return;
    }
    if (['repeat', 'repeat that', 'say that again', 'what did you say'].includes(command)) {
      reply(state.lastResponse || 'I do not have a previous response to repeat.');
      return;
    }
    if (['stop listening', 'pause listening', 'go to sleep'].includes(command)) {
      reply('Listening is stopping. Tap Start Listening whenever you want to use voice commands again.');
      stopListening('Listening is off');
      return;
    }
    if (['what time is it', 'time', 'tell me the time', 'current time'].includes(command)) {
      reply(`It is ${new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}.`);
      return;
    }
    if (['what is the date', 'date', "today's date", 'todays date', 'what day is it'].includes(command)) {
      reply(`Today is ${new Date().toLocaleDateString([], {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'})}.`);
      return;
    }
    if (command.includes('battery')) {
      await getBatteryAnswer();
      return;
    }
    if (command.startsWith('open ')) {
      const target = command.slice(5).trim();
      const destinations = {
        'youtube': 'https://www.youtube.com', 'google': 'https://www.google.com',
        'gmail': 'https://mail.google.com', 'wikipedia': 'https://www.wikipedia.org',
        'chatgpt': 'https://chatgpt.com', 'bing': 'https://www.bing.com',
        'whatsapp': 'https://www.whatsapp.com', 'maps': 'https://maps.google.com',
        'google maps': 'https://maps.google.com', 'spotify': 'https://open.spotify.com',
        'browser': 'https://www.google.com', 'web browser': 'https://www.google.com'
      };
      if (destinations[target]) {
        reply(`Opening ${target}.`);
        setTimeout(() => openWeb(destinations[target]), 350);
      } else if (/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(target)) {
        const url = /^https?:\/\//i.test(target) ? target : `https://${target}`;
        reply('Opening website.');
        setTimeout(() => openWeb(url), 350);
      } else {
        reply(`I do not have a shortcut for ${target}. Try YouTube, Google, Gmail, Maps, WhatsApp, ChatGPT, or Spotify.`);
      }
      return;
    }
    if (command.startsWith('open website ')) {
      const address = command.slice(13).trim().replace(/\s/g, '');
      if (!/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(address)) {
        reply('Please say a valid website address, or say search for followed by your topic.');
        return;
      }
      const url = /^https?:\/\//i.test(address) ? address : `https://${address}`;
      reply('Opening website.');
      setTimeout(() => openWeb(url), 350);
      return;
    }
    if (command.startsWith('search for ') || command.startsWith('search ') || command.startsWith('google ')) {
      const query = command.replace(/^(search for |search |google )/, '').trim();
      if (!query) { reply('What should I search for?'); return; }
      reply(`Searching the web for ${query}.`);
      setTimeout(() => openWeb(`https://www.google.com/search?q=${encodeURIComponent(query)}`), 350);
      return;
    }
    if (command.startsWith('close ')) {
      reply('Android does not allow a website app to force-close other phone apps. You can close them yourself from the Android app switcher.');
      return;
    }
    if (['volume up', 'volume down', 'mute', 'shutdown phone', 'restart phone', 'cpu status', 'ram status', 'system status'].includes(command)) {
      reply('Android protects those system controls from web apps. Please use your phone buttons or Android Settings for that action.');
      return;
    }
    await answerOnline(command);
  }

  listenButton.addEventListener('click', () => {
    if (state.listening) stopListening();
    else startListening();
  });

  $('commandForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const command = commandInput.value.trim();
    commandInput.value = '';
    if (command) handleCommand(command, 'typed');
  });

  document.querySelectorAll('[data-command]').forEach((button) => {
    button.addEventListener('click', () => handleCommand(button.dataset.command, 'typed'));
  });

  $('clearButton').addEventListener('click', () => {
    conversation.replaceChildren();
    addMessage('assistant', 'Conversation cleared. What would you like me to do?');
  });

  languageSelect.addEventListener('change', () => {
    const wasListening = state.listening;
    if (wasListening) {
      stopListening('Changing speech language…');
      startListening();
    }
  });

  // This mobile edition intentionally stops microphone use when the app is hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.listening) stopListening('Paused because the app is not open');
  });
  window.addEventListener('pagehide', () => {
    if (state.listening) stopListening('App closed');
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // The app remains usable online even if offline caching is unavailable.
      });
    });
  }
})();
