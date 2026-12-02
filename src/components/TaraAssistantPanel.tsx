import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  Loader2,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { taraService } from '../services';
import type { TaraMessage } from '../types/caregrid';
import { isHospitalAdmin, isManagerRole } from '../utils/permissions';
import { formatISTTime } from '../utils/time';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionConstructor():
  | (new () => SpeechRecognitionInstance)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, unknown>;
  const Ctor = (win.SpeechRecognition || win.webkitSpeechRecognition) as
    | (new () => SpeechRecognitionInstance)
    | undefined;
  return Ctor ?? null;
}

export function TaraAssistantPanel({
  compact = false,
  onNavigate,
}: {
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const { currentUser } = useApp();
  const [language, setLanguage] = useState<'en' | 'kn'>('en');
  const [input, setInput] = useState('');
  const [recognisedText, setRecognisedText] = useState('');
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [messages, setMessages] = useState<TaraMessage[]>([
    {
      id: 'tara_welcome',
      sender: 'tara',
      language: 'en',
      text: 'Hello, I am TARA. I read CareGrid hospital records to answer questions for your role. I never modify schedules, leave, or staff records on my own.',
      timestamp: new Date().toISOString(),
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const speechSupported = useMemo(
    () => getSpeechRecognitionConstructor() !== null,
    []
  );
  const ttsSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, processing]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  const quickPrompts = useMemo(() => {
    if (!currentUser) return [];
    const list: Array<{ en: string; kn: string }> = [
      { en: 'Show my attendance', kn: 'ನನ್ನ ಹಾಜರಾತಿ ತೋರಿಸು' },
      { en: 'When is my next shift?', kn: 'ನನ್ನ ಮುಂದಿನ ಡ್ಯೂಟಿ ಯಾವಾಗ?' },
      { en: 'Read my latest notifications', kn: 'ನನ್ನ ಹೊಸ ಸೂಚನೆಗಳನ್ನು ಓದು' },
    ];
    if (isManagerRole(currentUser.role)) {
      list.push(
        {
          en: "Show today's department attendance",
          kn: 'ಇಂದಿನ ವಿಭಾಗದ ಹಾಜರಾತಿ ತೋರಿಸು',
        },
        {
          en: 'Find an available nurse for the emergency department',
          kn: 'ತುರ್ತು ವಿಭಾಗಕ್ಕೆ ಲಭ್ಯವಿರುವ ನರ್ಸ್ ಹುಡುಕು',
        },
        {
          en: 'Who is at risk of fatigue today?',
          kn: 'ಇಂದು ಆಯಾಸದ ಅಪಾಯದಲ್ಲಿರುವವರು ಯಾರು?',
        }
      );
    }
    if (isHospitalAdmin(currentUser.role) || currentUser.role === 'Duty Manager') {
      list.push({
        en: 'Show the hospital staffing overview',
        kn: 'ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿ ಸ್ಥಿತಿಯನ್ನು ತೋರಿಸು',
      });
    }
    return list;
  }, [currentUser]);

  const speakText = (text: string, lang: 'en' | 'kn') => {
    if (!speakReplies || !ttsSupported) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang === 'kn' ? 'kn-IN' : 'en-IN';
      window.speechSynthesis.speak(utterance);
    } catch {
      // Speech synthesis failed silently
    }
  };

  const handleSend = async (overrideQuery?: string) => {
    const queryText = (overrideQuery ?? input).trim();
    if (!queryText || processing) return;

    setVoiceError(null);
    if (!overrideQuery) setInput('');

    const userMsg: TaraMessage = {
      id: `msg_u_${Date.now()}`,
      sender: 'user',
      language,
      text: queryText,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setProcessing(true);

    try {
      const reply = await taraService.ask(queryText, language);
      const taraMsg: TaraMessage = {
        id: `msg_t_${Date.now()}`,
        sender: 'tara',
        language,
        text: reply.text,
        links: reply.links,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, taraMsg]);
      speakText(reply.text, language);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process query.';
      setMessages((prev) => [
        ...prev,
        {
          id: `msg_e_${Date.now()}`,
          sender: 'tara',
          language,
          text: msg,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setProcessing(false);
    }
  };

  const toggleMicrophone = () => {
    setVoiceError(null);
    if (!speechSupported) {
      setVoiceError(
        language === 'kn'
          ? 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಬೆಂಬಲಿತವಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.'
          : 'Browser Web Speech API is not supported here. Please use typed input below.'
      );
      return;
    }

    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) return;

    try {
      const recognition = new Ctor();
      recognition.lang = language === 'kn' ? 'kn-IN' : 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setRecognisedText(transcript);
          setInput(transcript);
          void handleSend(transcript);
        }
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (language === 'kn') {
          setVoiceError(
            `ಕನ್ನಡ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ ಅಥವಾ ವಿಫಲವಾಗಿದೆ (${event.error}). ದಯವಿಟ್ಟು ಟೈಪ್ ಮಾಡಿದ ಆದೇಶವನ್ನು ಬಳಸಿ.`
          );
        } else {
          setVoiceError(
            `Voice recognition error (${event.error}). Please type your command below.`
          );
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      setRecognisedText('');
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError(
        language === 'kn'
          ? 'ಈ ಸಾಧನದಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಬೆಂಬಲಿತವಾಗಿಲ್ಲ. ಟೈಪ್ ಮಾಡಿ ಮುಂದುವರಿಸಿ.'
          : 'Unable to start microphone speech recognition. Please use typed commands.'
      );
    }
  };

  return (
    <div
      className={`flex flex-col bg-white ${
        compact ? 'h-full' : 'min-h-[560px] rounded-xl border border-slate-200'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white">
            <Bot className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              TARA Assistant
            </h2>
            <p className="text-xs text-slate-500">
              Read-only assistant · Assistant, not agent
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center rounded-lg bg-slate-100 p-0.5"
            role="group"
            aria-label="TARA language"
          >
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                language === 'en'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage('kn')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                language === 'kn'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ಕನ್ನಡ
            </button>
          </div>

          {ttsSupported && (
            <button
              type="button"
              onClick={() => setSpeakReplies((v) => !v)}
              aria-label={speakReplies ? 'Mute spoken replies' : 'Speak replies'}
              title={speakReplies ? 'Spoken replies on' : 'Spoken replies off'}
              className={`rounded-lg border p-1.5 transition-colors ${
                speakReplies
                  ? 'border-teal-300 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
              }`}
            >
              {speakReplies ? (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
        <p className="mb-1.5 text-xs font-medium text-slate-500">
          {language === 'kn' ? 'ತ್ವರಿತ ಆದೇಶಗಳು' : 'Suggested commands'}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((p) => {
            const label = language === 'kn' ? p.kn : p.en;
            return (
              <button
                key={p.en}
                type="button"
                onClick={() => void handleSend(label)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900"
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Conversation History */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.sender === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div
              className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                msg.sender === 'user'
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-800'
              }`}
            >
              <p>{msg.text}</p>
              {msg.links && msg.links.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {msg.links.map((lk) => (
                    <Link
                      key={lk.to}
                      to={lk.to}
                      onClick={onNavigate}
                      className="inline-flex items-center gap-1 rounded-md border border-teal-300 bg-white px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                    >
                      <span>{lk.label}</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <span className="mt-1 text-[11px] text-slate-400 tabular-nums">
              {msg.sender === 'user' ? 'You' : 'TARA'} ·{' '}
              {formatISTTime(msg.timestamp)}
            </span>
          </div>
        ))}

        {processing && (
          <div className="flex items-center gap-2 text-xs font-medium text-teal-700">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>
              {language === 'kn'
                ? 'ದಾಖಲೆಗಳನ್ನು ಪರಿಶೀಲಿಸುತ್ತಿದೆ…'
                : 'Checking CareGrid records…'}
            </span>
          </div>
        )}

        {listening && (
          <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-800">
            <Mic className="h-4 w-4 animate-pulse" aria-hidden="true" />
            <span>
              {language === 'kn'
                ? 'ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದೆ… ಮಾತನಾಡಿ'
                : 'Listening… speak your command'}
            </span>
          </div>
        )}

        {recognisedText && (
          <div className="text-xs text-slate-500">
            Recognised speech: <span className="font-medium">{recognisedText}</span>
          </div>
        )}

        {voiceError && (
          <div
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            {voiceError}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input Area */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="flex items-center gap-2 border-t border-slate-200 p-3"
      >
        <button
          type="button"
          onClick={toggleMicrophone}
          aria-label={listening ? 'Stop voice input' : 'Start voice input'}
          title={
            speechSupported
              ? listening
                ? 'Listening (click to stop)'
                : 'Voice command'
              : 'Voice input unavailable in this browser'
          }
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            listening
              ? 'border-rose-300 bg-rose-50 text-rose-700'
              : speechSupported
              ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              : 'border-slate-200 bg-slate-100 text-slate-400'
          }`}
        >
          {listening ? (
            <MicOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Mic className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <label htmlFor="tara-command-input" className="sr-only">
          Ask TARA
        </label>
        <input
          id="tara-command-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            language === 'kn'
              ? 'ಕನ್ನಡ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ…'
              : 'Type a question or command…'
          }
          className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
        />

        <button
          type="submit"
          disabled={processing || !input.trim()}
          aria-label="Send command to TARA"
          className="flex h-10 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 text-sm font-medium text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Ask</span>
        </button>
      </form>
    </div>
  );
}
