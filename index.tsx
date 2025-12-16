import React, { useState, useRef, useEffect, useCallback } from 'react';
import { GoogleGenAI } from "@google/genai";
import { createRoot } from 'react-dom/client';

const MODEL_IMAGE_GEN = 'gemini-2.5-flash-image';
const MODEL_TEXT_GEN = 'gemini-2.5-flash';

// --- Shared Constants ---

// Background Presets (for Live Mode)
const BACKGROUND_PRESETS = [
  "Modern Studio",
  "Luxury Penthouse",
  "Tropical Beach",
  "Cyberpunk City",
  "Vintage Library",
  "Red Carpet Event",
  "Snowy Mountain",
  "Futuristic Space Station",
  "Cozy Coffee Shop",
  "Enchanted Forest"
];

// Aesthetic Presets (for Live Mode)
const AESTHETIC_PRESETS = [
  "Cinematic",
  "Minimalist",
  "Retro Futurism",
  "Steampunk",
  "Art Deco",
  "Tropical Grunge",
  "Vaporwave",
  "High Fashion",
  "Cybernetic",
  "Vintage Film"
];

// Color Palettes (for Photo Mode)
const COLOR_PALETTES = [
  { name: "Earth Tones", colors: ["#A0522D", "#D2B48C", "#556B2F"], prompt: "earthy tones like beige, brown, and olive" },
  { name: "Monochrome", colors: ["#000000", "#808080", "#FFFFFF"], prompt: "a monochrome palette of black, white, and grey" },
  { name: "Pastel Dream", colors: ["#FFB7B2", "#B5EAD7", "#E2F0CB"], prompt: "soft pastel colors like mint, lavender, and blush" },
  { name: "Vibrant Pop", colors: ["#FF0055", "#FFD700", "#0055FF"], prompt: "vibrant, high-contrast colors like neon pink, yellow, and electric blue" },
  { name: "Oceanic", colors: ["#000080", "#4169E1", "#87CEEB"], prompt: "cool ocean tones like navy, teal, and sky blue" }
];

// Hair Colors
const HAIR_COLORS = [
    { name: "Blonde", hex: "#E6BE8A" },
    { name: "Brunette", hex: "#4B3621" },
    { name: "Black", hex: "#1a1a1a" },
    { name: "Red", hex: "#8D4004" },
    { name: "Silver", hex: "#C0C0C0" },
    { name: "Pink", hex: "#FF69B4" },
    { name: "Blue", hex: "#1E90FF" },
    { name: "Purple", hex: "#800080" },
];

// --- Helper: Error Parser ---
const parseApiError = (e: any): string => {
    console.error("Full API Error:", e);
    
    // 1. Check for the specific JSON structure from the error message
    if (e.error && e.error.code === 429) {
        return "⚠️ API Quota Exceeded. Please wait a minute before trying again.";
    }

    const str = JSON.stringify(e);
    const msg = (e.message || "").toLowerCase();
    
    if (
        e.status === 429 || 
        msg.includes('429') || 
        msg.includes('quota') || 
        msg.includes('resource_exhausted') ||
        str.includes('RESOURCE_EXHAUSTED') ||
        str.includes('429')
    ) {
        return "⚠️ API Quota Exceeded. Please wait a minute before trying again.";
    }
    return "An error occurred. Please try again.";
};

// --- Global Types for Face API ---
declare global {
  interface Window {
    blazeface: any;
    tf: any;
  }
}

// --- Loading Component ---

const LoadingOverlay = ({ message, progress }: { message: string, progress: number }) => (
  <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm z-50 flex flex-col items-center justify-center p-6 text-center animate-fade-in rounded-2xl">
    <div className="w-16 h-16 mb-4 relative">
        <div className="absolute inset-0 border-4 border-slate-700 rounded-full"></div>
        <div className="absolute inset-0 border-4 border-purple-500 rounded-full border-t-transparent animate-spin"></div>
    </div>
    <h3 className="text-xl font-bold text-white mb-2 animate-pulse">{message}</h3>
    <div className="w-48 h-1.5 bg-slate-700 rounded-full overflow-hidden mt-2">
        <div 
            className="h-full bg-gradient-to-r from-purple-500 to-pink-500 transition-all duration-300 ease-out"
            style={{ width: `${progress}%` }}
        ></div>
    </div>
    <p className="text-slate-400 text-xs mt-3 font-mono">Estimated time: ~5-10s</p>
  </div>
);

// --- Simple Camera Capture Component (for Outfit & Base Photo) ---
const SimpleCameraCapture = ({ 
    onCapture, 
    onClose, 
    initialFacingMode = 'environment' 
}: { 
    onCapture: (base64: string) => void, 
    onClose: () => void,
    initialFacingMode?: 'user' | 'environment'
}) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [facingMode, setFacingMode] = useState<'user' | 'environment'>(initialFacingMode);
    const [stream, setStream] = useState<MediaStream | null>(null);

    useEffect(() => {
        const start = async () => {
            if (stream) {
                stream.getTracks().forEach(t => t.stop());
            }
            try {
                const newStream = await navigator.mediaDevices.getUserMedia({ 
                    video: { facingMode: facingMode } 
                });
                setStream(newStream);
                if (videoRef.current) videoRef.current.srcObject = newStream;
            } catch (e) {
                console.error("Camera fail", e);
            }
        };
        start();
        return () => {
            // Cleanup happens when component unmounts or facingMode changes (triggering new effect)
             // We'll clean up the *current* stream ref in the effect cleanup? 
             // Actually better to just cleanup in the effect return.
        };
    }, [facingMode]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (stream) stream.getTracks().forEach(t => t.stop());
        };
    }, [stream]);

    const handleSnap = () => {
        if (!videoRef.current) return;
        const canvas = document.createElement('canvas');
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        
        const ctx = canvas.getContext('2d');
        if (facingMode === 'user') {
            // Mirror selfie cam
            ctx?.translate(canvas.width, 0);
            ctx?.scale(-1, 1);
        }
        
        ctx?.drawImage(videoRef.current, 0, 0);
        const data = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
        onCapture(data);
    };

    const toggleCamera = () => {
        setFacingMode(prev => prev === 'user' ? 'environment' : 'user');
    };

    return (
        <div className="fixed inset-0 z-[100] bg-black/90 flex flex-col items-center justify-center p-4 animate-fade-in">
            <div className="w-full max-w-md bg-slate-800 rounded-2xl overflow-hidden shadow-2xl relative">
                <video ref={videoRef} autoPlay playsInline className={`w-full h-auto ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`} />
                
                {/* Camera Overlay Controls */}
                <div className="absolute top-4 right-4">
                     <button onClick={toggleCamera} className="bg-black/50 text-white p-3 rounded-full hover:bg-white/20 backdrop-blur-md transition-all">
                        <i className="fa-solid fa-rotate"></i>
                     </button>
                </div>

                <div className="p-6 flex justify-between items-center bg-slate-900">
                    <button onClick={onClose} className="text-slate-400 hover:text-white font-medium">Cancel</button>
                    <button 
                        onClick={handleSnap}
                        className="w-16 h-16 rounded-full bg-white border-4 border-slate-300 flex items-center justify-center shadow-lg hover:scale-105 transition-transform"
                    >
                        <div className="w-12 h-12 rounded-full bg-slate-900"></div>
                    </button>
                    <div className="w-12"></div> {/* Spacer */}
                </div>
            </div>
        </div>
    );
};

// --- Voice Assistant Hook & Component ---

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

const useVoiceAssistant = (onCommand: (text: string) => void) => {
  const [isListening, setIsListening] = useState(false);
  const [lastCommand, setLastCommand] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const onCommandRef = useRef(onCommand);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.lang = 'en-US';
      recognition.interimResults = false;

      recognition.onstart = () => setIsListening(true);
      
      recognition.onresult = (event: any) => {
        const text = event.results[0][0].transcript;
        setLastCommand(text);
        onCommandRef.current(text);
        setIsListening(false);
      };

      recognition.onerror = (event: any) => {
        console.error("Speech recognition error", event.error);
        setIsListening(false);
      };

      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
    }
  }, []);

  const toggleListening = useCallback(() => {
    if (isListening) {
      recognitionRef.current?.stop();
    } else {
      setLastCommand(null);
      try {
        recognitionRef.current?.start();
      } catch (e) {
        console.error("Failed to start recognition", e);
      }
    }
  }, [isListening]);

  return { isListening, toggleListening, hasSupport: !!(window.SpeechRecognition || window.webkitSpeechRecognition), lastCommand };
};

const VoiceControl = ({ onCommand, hints }: { onCommand: (text: string) => void, hints?: string[] }) => {
  const { isListening, toggleListening, hasSupport, lastCommand } = useVoiceAssistant(onCommand);

  if (!hasSupport) return null;

  return (
    <div className="fixed bottom-6 left-6 z-50 flex items-end gap-4">
      <div className="flex flex-col items-start gap-2">
        {isListening && (
           <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white px-4 py-3 rounded-xl border border-red-500/50 shadow-2xl animate-fade-in-up flex items-center gap-3">
              <div className="flex gap-1 items-center h-4">
                  <span className="w-1 h-2 bg-red-500 rounded-full animate-[bounce_1s_infinite]"></span>
                  <span className="w-1 h-4 bg-red-500 rounded-full animate-[bounce_1s_infinite_0.1s]"></span>
                  <span className="w-1 h-2 bg-red-500 rounded-full animate-[bounce_1s_infinite_0.2s]"></span>
              </div>
              <div>
                  <div className="font-bold text-sm">Listening...</div>
                  {hints && <div className="text-[10px] text-slate-400">Try "{hints[0]}"</div>}
              </div>
           </div>
        )}
        {lastCommand && !isListening && (
            <div className="bg-slate-900/90 text-purple-300 px-4 py-2 rounded-lg border border-purple-500/30 shadow-xl animate-fade-in-up delay-75">
                <i className="fa-solid fa-microphone-lines mr-2"></i>
                "{lastCommand}"
            </div>
        )}
      </div>

      <button
        onClick={toggleListening}
        className={`w-14 h-14 rounded-full flex items-center justify-center shadow-2xl transition-all hover:scale-110 border-4 ${isListening ? 'bg-red-500 border-red-200 animate-pulse text-white' : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:border-purple-400'}`}
        title="Voice Control"
      >
        <i className={`fa-solid ${isListening ? 'fa-microphone-lines' : 'fa-microphone'} text-xl`}></i>
      </button>
    </div>
  );
};

// --- Live Stylist Component ---

function LiveStylist() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null); // Track stream separately for cleanup
  
  const [generatedLook, setGeneratedLook] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [loadingState, setLoadingState] = useState<{ active: boolean, message: string, progress: number }>({ active: false, message: '', progress: 0 });
  
  // Face Detection State
  const [faceModel, setFaceModel] = useState<any>(null);
  const [isFaceDetected, setIsFaceDetected] = useState(false);
  
  // Background/Scene Controls State
  const [showSceneControls, setShowSceneControls] = useState(false);
  const [customBgPrompt, setCustomBgPrompt] = useState("");
  const [bgInputError, setBgInputError] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [selectedAesthetic, setSelectedAesthetic] = useState<string | null>(null);

  // Fake Progress Effect
  useEffect(() => {
    let interval: any;
    if (loadingState.active) {
        setLoadingState(prev => ({ ...prev, progress: 5 }));
        interval = setInterval(() => {
            setLoadingState(prev => {
                if (prev.progress >= 95) return prev;
                // Slow down as it gets closer to 90
                const increment = prev.progress > 80 ? 0.5 : prev.progress > 50 ? 2 : 5;
                return { ...prev, progress: prev.progress + increment };
            });
        }, 500);
    } else {
        setLoadingState(prev => ({ ...prev, progress: 0 }));
    }
    return () => clearInterval(interval);
  }, [loadingState.active]);

  const stopCamera = () => {
    if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
    }
    if (videoRef.current) {
        videoRef.current.srcObject = null;
    }
  };

  const startCamera = async () => {
    stopCamera();
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' }, // Request front camera
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Camera Error:", err);
      setCameraError("Permission denied or camera in use. Please check browser settings.");
    }
  };

  useEffect(() => {
    startCamera();
    // Load Blazeface
    const loadFaceModel = async () => {
        try {
            await window.tf.setBackend('webgl');
            const model = await window.blazeface.load();
            setFaceModel(model);
        } catch(e) { console.log("Failed to load face model", e) }
    };
    loadFaceModel();

    return () => stopCamera();
  }, []);

  // Face Detection Loop
  useEffect(() => {
    if (!faceModel || !videoRef.current) return;
    
    let animationId: number;
    const detectFaces = async () => {
        if (videoRef.current && videoRef.current.readyState === 4 && canvasRef.current) {
            const predictions = await faceModel.estimateFaces(videoRef.current, false);
            setIsFaceDetected(predictions.length > 0);
            
            // Draw
            const ctx = canvasRef.current.getContext('2d');
            if (ctx) {
                ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                canvasRef.current.width = videoRef.current.videoWidth;
                canvasRef.current.height = videoRef.current.videoHeight;
                
                if (predictions.length > 0) {
                    predictions.forEach((pred: any) => {
                        const start = pred.topLeft;
                        const end = pred.bottomRight;
                        const size = [end[0] - start[0], end[1] - start[1]];
                        ctx.strokeStyle = '#a855f7'; // Purple-500
                        ctx.lineWidth = 4;
                        ctx.strokeRect(start[0], start[1], size[0], size[1]);
                    });
                }
            }
        }
        animationId = requestAnimationFrame(detectFaces);
    };
    detectFaces();
    return () => cancelAnimationFrame(animationId);
  }, [faceModel, videoRef.current?.readyState]);


  // Validate Custom Input
  const validatePrompt = (text: string) => {
      if (text.length > 100) return "Prompt too long (max 100 chars)";
      if (!/^[a-zA-Z0-9\s,.-]*$/.test(text)) return "Invalid characters used";
      const unsafeWords = ["naked", "nude", "violence", "blood"];
      if (unsafeWords.some(w => text.toLowerCase().includes(w))) return "Inappropriate content detected";
      return null;
  };

  useEffect(() => {
      setBgInputError(validatePrompt(customBgPrompt));
  }, [customBgPrompt]);


  const generateLook = async (type: 'hairstyle' | 'outfit' | 'background') => {
    if (!videoRef.current || !process.env.API_KEY) return;
    setApiError(null);

    // Capture Frame
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    canvas.getContext('2d')?.drawImage(videoRef.current, 0, 0);
    const base64Image = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];

    let prompt = "";
    let loadingMsg = "";

    if (type === 'hairstyle') {
        prompt = "Keep the person's face and clothes exactly the same. Only change their hairstyle to something trendy and suitable for their face shape. Photorealistic.";
        loadingMsg = "Designing new hairstyle...";
    } else if (type === 'outfit') {
        prompt = "Keep the person's face and hair exactly the same. Only change their outfit to something stylish and modern. Photorealistic.";
        loadingMsg = "Styling new outfit...";
    } else if (type === 'background') {
        const scene = customBgPrompt || selectedPreset || "Modern Studio";
        const style = selectedAesthetic || "Cinematic";
        
        prompt = `
            TRANSFORM ENTIRE SCENE:
            1. BACKGROUND: Change background to ${scene}.
            2. AESTHETIC: Apply a ${style} visual style.
            3. OUTFIT & HAIR: Change the person's outfit and hair to MATCH the context of ${scene}. 
               (e.g., if scene is beach -> swimwear/casual; if formal -> suit/gown).
            4. IDENTITY: Preserve the person's face and pose perfectly.
            Output a photorealistic image.
        `;
        loadingMsg = "Transforming Scene & Style...";
    }

    setLoadingState({ active: true, message: loadingMsg, progress: 0 });

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const imagePart = { inlineData: { mimeType: 'image/jpeg', data: base64Image } };
      
      const response = await ai.models.generateContent({
        model: MODEL_IMAGE_GEN,
        contents: { parts: [imagePart, { text: prompt }] },
      });

      // Handle response
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
            const url = `data:image/png;base64,${part.inlineData.data}`;
            setGeneratedLook(url);
        }
      }
    } catch (e: any) {
      setApiError(parseApiError(e));
    } finally {
      setLoadingState({ active: false, message: '', progress: 0 });
    }
  };

  const handleVoiceCommand = (cmd: string) => {
      // Prevent spamming commands while loading
      if (loadingState.active) return;
      if (apiError && apiError.includes('Quota')) return;

      const lower = cmd.toLowerCase();
      if (lower.includes('hairstyle') || lower.includes('hair')) generateLook('hairstyle');
      else if (lower.includes('outfit') || lower.includes('clothes')) generateLook('outfit');
      else if (lower.includes('reset')) setGeneratedLook(null);
      else if (lower.includes('background') || lower.includes('scene')) setShowSceneControls(true);
  };

  const downloadLook = () => {
      if (generatedLook) {
          const a = document.createElement('a');
          a.href = generatedLook;
          a.download = `ai-style-${Date.now()}.png`;
          a.click();
      }
  };

  return (
    <div className="relative w-full h-full flex flex-col md:flex-row bg-slate-900 rounded-3xl overflow-hidden border border-slate-700 shadow-2xl">
      {/* Error Banners */}
      {cameraError && (
          <div className="absolute top-0 left-0 right-0 z-50 bg-red-500/90 text-white p-4 text-center">
              <i className="fa-solid fa-video-slash mr-2"></i>{cameraError}
              <button onClick={startCamera} className="ml-4 underline hover:text-white font-bold">Retry</button>
          </div>
      )}
      {apiError && (
          <div className="absolute top-0 left-0 right-0 z-50 bg-red-600/90 text-white p-4 text-center animate-fade-in-down">
              <i className="fa-solid fa-circle-exclamation mr-2"></i>{apiError}
          </div>
      )}

      {/* Main Video Area */}
      <div className={`relative flex-1 bg-black flex items-center justify-center transition-all duration-500 ${generatedLook ? 'w-1/2' : 'w-full'}`}>
         <video 
            ref={videoRef} 
            autoPlay 
            playsInline 
            className="h-full w-full object-cover transform scale-x-[-1]" 
         />
         <canvas ref={canvasRef} className="absolute inset-0 w-full h-full transform scale-x-[-1] pointer-events-none" />
         
         {!isFaceDetected && !cameraError && (
             <div className="absolute top-4 left-4 bg-yellow-500/80 text-black px-3 py-1 rounded-full text-sm font-bold animate-pulse">
                 <i className="fa-solid fa-face-search mr-2"></i> Finding Face...
             </div>
         )}
         {isFaceDetected && (
             <div className="absolute top-4 left-4 bg-green-500/80 text-white px-3 py-1 rounded-full text-sm font-bold">
                 <i className="fa-solid fa-face-smile mr-2"></i> Face Identified
             </div>
         )}

         {/* Controls Overlay */}
         <div className="absolute bottom-6 left-0 right-0 flex justify-center gap-4 px-4 z-20 flex-wrap">
            <button 
                onClick={() => generateLook('hairstyle')}
                disabled={!isFaceDetected || loadingState.active || !!apiError}
                className="bg-purple-600 hover:bg-purple-500 text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg hover:scale-105 disabled:opacity-50 disabled:scale-100 flex items-center gap-2"
            >
                <i className="fa-solid fa-scissors"></i> New Hair
            </button>
            <button 
                onClick={() => generateLook('outfit')}
                disabled={!isFaceDetected || loadingState.active || !!apiError}
                className="bg-pink-600 hover:bg-pink-500 text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg hover:scale-105 disabled:opacity-50 disabled:scale-100 flex items-center gap-2"
            >
                <i className="fa-solid fa-shirt"></i> New Outfit
            </button>
            <button 
                onClick={() => setShowSceneControls(!showSceneControls)}
                className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg hover:scale-105 flex items-center gap-2"
            >
                <i className="fa-solid fa-image"></i> Change Scene
            </button>
         </div>
      </div>

      {/* Scene Controls Panel */}
      {showSceneControls && (
          <div className="absolute top-16 left-4 right-4 md:left-auto md:right-4 md:w-80 bg-slate-800/95 backdrop-blur-md p-4 rounded-2xl border border-slate-600 shadow-2xl z-30 animate-slide-in-right">
              <div className="flex justify-between items-center mb-4">
                  <h3 className="text-white font-bold"><i className="fa-solid fa-clapperboard mr-2 text-purple-400"></i>Scene & Style</h3>
                  <button onClick={() => setShowSceneControls(false)} className="text-slate-400 hover:text-white"><i className="fa-solid fa-times"></i></button>
              </div>

              <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1 custom-scrollbar">
                  <div>
                      <label className="text-xs text-slate-400 uppercase font-bold tracking-wider mb-2 block">Aesthetic Style</label>
                      <div className="flex flex-wrap gap-2">
                          {AESTHETIC_PRESETS.map(style => (
                              <button 
                                key={style}
                                onClick={() => setSelectedAesthetic(style)}
                                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${selectedAesthetic === style ? 'bg-purple-500 border-purple-400 text-white' : 'bg-slate-700 border-slate-600 text-slate-300 hover:border-purple-400'}`}
                              >
                                {style}
                              </button>
                          ))}
                      </div>
                  </div>

                  <div>
                      <label className="text-xs text-slate-400 uppercase font-bold tracking-wider mb-2 block">Location / Scene</label>
                      <div className="flex flex-wrap gap-2 mb-3">
                          {BACKGROUND_PRESETS.map(preset => (
                              <button 
                                key={preset}
                                onClick={() => { setSelectedPreset(preset); setCustomBgPrompt(""); }}
                                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${selectedPreset === preset ? 'bg-pink-500 border-pink-400 text-white' : 'bg-slate-700 border-slate-600 text-slate-300 hover:border-pink-400'}`}
                              >
                                {preset}
                              </button>
                          ))}
                      </div>
                      <input 
                        type="text" 
                        value={customBgPrompt}
                        onChange={(e) => { setCustomBgPrompt(e.target.value); setSelectedPreset(null); }}
                        placeholder="Or type custom scene..."
                        className={`w-full bg-slate-900 border ${bgInputError ? 'border-red-500' : 'border-slate-600'} rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-purple-500`}
                      />
                      {bgInputError && <p className="text-red-400 text-xs mt-1">{bgInputError}</p>}
                  </div>

                  <div className="bg-slate-900/50 p-3 rounded-lg border border-slate-700/50">
                      <p className="text-xs text-slate-400"><i className="fa-solid fa-info-circle mr-1"></i>Transforming the scene will also update your <strong>outfit</strong> and <strong>hairstyle</strong> to match.</p>
                  </div>

                  <button 
                    onClick={() => generateLook('background')}
                    disabled={!!bgInputError || (!customBgPrompt && !selectedPreset) || loadingState.active || !!apiError}
                    className="w-full bg-gradient-to-r from-purple-600 to-pink-600 text-white py-3 rounded-xl font-bold shadow-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Transform Scene
                  </button>
              </div>
          </div>
      )}

      {/* Generated Result View (Split Screen) */}
      {generatedLook && (
          <div className="flex-1 bg-slate-800 relative flex items-center justify-center border-l border-slate-700 animate-slide-in-right">
              {loadingState.active && <LoadingOverlay message={loadingState.message} progress={loadingState.progress} />}
              
              <img src={generatedLook} alt="Generated Look" className="max-h-full max-w-full object-contain" />
              
              <div className="absolute top-4 right-4 flex gap-2">
                  <button onClick={downloadLook} className="bg-slate-900/80 hover:bg-slate-700 text-white w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition-all" title="Download">
                      <i className="fa-solid fa-download"></i>
                  </button>
                  <button onClick={() => setGeneratedLook(null)} className="bg-slate-900/80 hover:bg-red-500/80 text-white w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition-all" title="Close">
                      <i className="fa-solid fa-times"></i>
                  </button>
              </div>
          </div>
      )}

      {/* Loading Overlay (if generated look isn't visible yet but loading is active) */}
      {loadingState.active && !generatedLook && (
          <div className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center">
              <LoadingOverlay message={loadingState.message} progress={loadingState.progress} />
          </div>
      )}
      
      <VoiceControl onCommand={handleVoiceCommand} hints={["Change hairstyle", "New outfit", "Reset"]} />
    </div>
  );
}

// --- Photo Analysis Component ---

function PhotoAnalysis() {
    const [originalImage, setOriginalImage] = useState<string | null>(null);
    const [resultImage, setResultImage] = useState<string | null>(null);
    const [loadingState, setLoadingState] = useState<{ active: boolean, message: string, progress: number }>({ active: false, message: '', progress: 0 });
    const [apiError, setApiError] = useState<string | null>(null);
    
    // Rating Data
    const [ratingData, setRatingData] = useState<{score: number, critique: string, tips: string[]} | null>(null);
    
    // Lighting Analysis Data
    const [lightingData, setLightingData] = useState<{condition: string, advice: string, recommendedColors: string[]} | null>(null);

    // Stylist Explanation
    const [explanation, setExplanation] = useState<string | null>(null);

    // Garment / Try-on State
    const [garmentImage, setGarmentImage] = useState<string | null>(null);
    const [activeCamera, setActiveCamera] = useState<'base' | 'garment' | null>(null);
    const [garmentCategory, setGarmentCategory] = useState<'general' | 'top' | 'bottom' | 'shoes'>('general');

    // Fake Progress
    useEffect(() => {
        let interval: any;
        if (loadingState.active) {
            setLoadingState(prev => ({ ...prev, progress: 10 }));
            interval = setInterval(() => {
                setLoadingState(prev => {
                    if (prev.progress >= 95) return prev;
                    return { ...prev, progress: prev.progress + (Math.random() * 5) };
                });
            }, 500);
        }
        return () => clearInterval(interval);
    }, [loadingState.active]);

    const handleUpload = (e: React.ChangeEvent<HTMLInputElement>, type: 'base' | 'garment') => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (evt) => {
                const b64 = (evt.target?.result as string).split(',')[1];
                if (type === 'base') {
                    setOriginalImage(b64);
                    setResultImage(null);
                    setRatingData(null);
                    setExplanation(null);
                    setLightingData(null);
                    setApiError(null);
                } else {
                    setGarmentImage(b64);
                }
            };
            reader.readAsDataURL(file);
        }
    };

    // 0. Analyze Lighting
    const analyzeLighting = async () => {
        if (!process.env.API_KEY || !originalImage) return;
        setApiError(null);
        setLoadingState({ active: true, message: 'Analyzing ambient lighting...', progress: 0 });
        try {
            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
            const prompt = `
                Analyze the ambient lighting in this photo.
                Identify the lighting condition (e.g., Natural Daylight, Golden Hour, Fluorescent Office, Dim Indoor, Flash Photography).
                Based ONLY on this lighting, provide specific fashion advice:
                1. What colors look best in this light?
                2. What fabrics or textures work well?
                Output ONLY JSON: { "condition": "string", "advice": "string", "recommendedColors": ["#hex", "#hex", "#hex", "#hex"] }
            `;
            const response = await ai.models.generateContent({
                model: MODEL_TEXT_GEN,
                contents: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: originalImage } }, { text: prompt }] }
            });

            const text = response.text || "";
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                setLightingData(JSON.parse(jsonMatch[0]));
            }
        } catch (e: any) {
            setApiError(parseApiError(e));
        } finally {
            setLoadingState({ active: false, message: '', progress: 0 });
        }
    };

    // 1. Analyze & Rate
    const rateStyle = async () => {
        if (!process.env.API_KEY || !originalImage) return;
        setApiError(null);
        setLoadingState({ active: true, message: 'Analyzing your fashion style...', progress: 0 });
        try {
            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
            const prompt = `
                Analyze the outfit and hairstyle in this image.
                Provide a score from 0 to 100 based on coordination, fit, and trendiness.
                Provide a short, constructive critique (max 2 sentences).
                Provide 3 specific, actionable tips to improve the look.
                Output ONLY JSON: { "score": number, "critique": string, "tips": string[] }
            `;
            const response = await ai.models.generateContent({
                model: MODEL_TEXT_GEN,
                contents: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: originalImage } }, { text: prompt }] }
            });

            const text = response.text || "";
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                setRatingData(JSON.parse(jsonMatch[0]));
            }
        } catch (e: any) {
            setApiError(parseApiError(e));
        } finally {
            setLoadingState({ active: false, message: '', progress: 0 });
        }
    };

    // 2. Transform (Generate Look)
    const transformImage = async (
        type: 'outfit' | 'hair' | 'try_on' | 'recolor' | 'refine', 
        extraData?: any
    ) => {
        if (!process.env.API_KEY || (!originalImage && !resultImage)) return;
        setApiError(null);
        
        // Use result image if available for cumulative editing, else original
        const sourceImage = resultImage || originalImage || "";

        let prompt = "";
        let loadingMsg = "";

        if (type === 'outfit') {
            prompt = "Replace the person's outfit with something high-fashion and trendy. Keep face, hair, and pose exactly the same. Photorealistic.";
            loadingMsg = "Designing new outfit...";
        } else if (type === 'hair') {
            const color = extraData ? ` Color: ${extraData}.` : "";
            prompt = `Change the person's hairstyle to a modern, flattering cut.${color} Keep face, clothes, and background exactly the same. Photorealistic.`;
            loadingMsg = "Styling hair...";
        } else if (type === 'recolor') {
            prompt = `Keep the outfit style and the person exactly the same. ONLY change the color palette of the clothing to ${extraData.prompt}. High quality, realistic texture.`;
            loadingMsg = `Recoloring to ${extraData.name}...`;
        } else if (type === 'refine') {
            prompt = `Improve this look based on these tips: ${extraData.join('. ')}. Keep the person's identity. Photorealistic.`;
            loadingMsg = "Applying style improvements...";
        } else if (type === 'try_on' && garmentImage) {
            prompt = `
                EXPERT VIRTUAL TAILOR TASK:
                1. The first image is the USER. The second image is the GARMENT (${garmentCategory}).
                2. Wear the GARMENT onto the USER realistically.
                3. FIT & DRAPE: Ensure the ${garmentCategory} follows the body's pose and gravity. 
                   - If TOP: wrap around shoulders/chest correctly. Tuck in if appropriate.
                   - If BOTTOM: fit waist and hips naturally.
                   - If SHOES: align with ground perspective and cast shadows.
                4. LIGHTING: Match the garment's lighting to the user's scene.
                5. PRESERVE: Keep user's face, hands, and other clothing parts (if not replaced) exactly the same.
                Output a photorealistic composite.
            `;
            loadingMsg = "Stitching garment...";
        }

        setLoadingState({ active: true, message: loadingMsg, progress: 0 });

        try {
            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
            const parts: any[] = [{ inlineData: { mimeType: 'image/jpeg', data: sourceImage } }];
            
            if (type === 'try_on' && garmentImage) {
                parts.push({ inlineData: { mimeType: 'image/jpeg', data: garmentImage } });
            }
            parts.push({ text: prompt });

            const response = await ai.models.generateContent({
                model: MODEL_IMAGE_GEN,
                contents: { parts }
            });

            // Extract Image
            let newImageUrl = null;
            for (const part of response.candidates?.[0]?.content?.parts || []) {
                if (part.inlineData) {
                    newImageUrl = `data:image/png;base64,${part.inlineData.data}`;
                    setResultImage(newImageUrl.split(',')[1]); // Store base64 for next turn
                }
            }

            // Generate Stylist Note (Text) if image successful
            if (newImageUrl && type === 'outfit') {
                setLoadingState({ active: true, message: "Writing stylist note...", progress: 90 });
                const noteResponse = await ai.models.generateContent({
                    model: MODEL_TEXT_GEN,
                    contents: { parts: [{ inlineData: { mimeType: 'image/png', data: newImageUrl.split(',')[1] } }, { text: "Explain why this new outfit was chosen for this person in 1 sentence." }] }
                });
                setExplanation(noteResponse.text || "A fresh new look for you.");
            }

        } catch (e: any) {
            setApiError(parseApiError(e));
        } finally {
            setLoadingState({ active: false, message: '', progress: 0 });
        }
    };

    const dismissTip = (index: number) => {
        if (!ratingData) return;
        const newTips = ratingData.tips.filter((_, i) => i !== index);
        setRatingData({ ...ratingData, tips: newTips });
    };

    const handleVoiceCommand = (cmd: string) => {
        if (!originalImage || loadingState.active) return;
        if (apiError && apiError.includes('Quota')) return;

        const lower = cmd.toLowerCase();
        if (lower.includes('rate') || lower.includes('judge')) rateStyle();
        else if (lower.includes('hair')) transformImage('hair');
        else if (lower.includes('outfit') || lower.includes('change clothes')) transformImage('outfit');
        else if (lower.includes('light') || lower.includes('color')) analyzeLighting();
        // Match color palettes
        const palette = COLOR_PALETTES.find(p => lower.includes(p.name.toLowerCase()));
        if (palette) transformImage('recolor', palette);
    };

    return (
        <div className="w-full h-full p-4 md:p-8 flex flex-col md:flex-row gap-8 overflow-y-auto">
            {activeCamera && (
                <SimpleCameraCapture 
                    onCapture={(b64) => { 
                        if (activeCamera === 'base') {
                            setOriginalImage(b64);
                            setResultImage(null);
                            setRatingData(null);
                            setExplanation(null);
                            setLightingData(null);
                            setApiError(null);
                        } else {
                            setGarmentImage(b64);
                        }
                        setActiveCamera(null); 
                    }} 
                    onClose={() => setActiveCamera(null)}
                    initialFacingMode={activeCamera === 'base' ? 'user' : 'environment'}
                />
            )}
            
            {/* Left: Input & Editor */}
            <div className="flex-1 flex flex-col gap-6">
                <div className="bg-slate-800 p-6 rounded-3xl border border-slate-700 shadow-xl">
                    <h2 className="text-xl font-bold text-white mb-4"><i className="fa-solid fa-camera mr-2 text-purple-400"></i>Photo Studio</h2>
                    
                    {apiError && (
                        <div className="bg-red-600/90 text-white p-3 rounded-lg mb-4 flex items-center animate-pulse">
                            <i className="fa-solid fa-circle-exclamation mr-2"></i> {apiError}
                        </div>
                    )}

                    <div className="relative aspect-[3/4] bg-slate-900 rounded-xl overflow-hidden border-2 border-dashed border-slate-700 hover:border-purple-500 transition-colors group">
                        {(resultImage || originalImage) ? (
                            <>
                                <img src={`data:image/jpeg;base64,${resultImage || originalImage}`} className="w-full h-full object-cover" />
                                <div className="absolute top-2 right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button onClick={() => setActiveCamera('base')} className="bg-black/60 text-white w-10 h-10 rounded-full hover:bg-purple-500 backdrop-blur-md flex items-center justify-center transition-colors shadow-lg" title="Retake Photo">
                                        <i className="fa-solid fa-camera"></i>
                                    </button>
                                    <label className="bg-black/60 text-white w-10 h-10 rounded-full hover:bg-pink-500 backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer shadow-lg" title="Upload New">
                                        <i className="fa-solid fa-upload"></i>
                                        <input type="file" className="hidden" onChange={(e) => handleUpload(e, 'base')} accept="image/*" />
                                    </label>
                                </div>
                            </>
                        ) : (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
                                <p className="text-slate-400 font-medium">Add a photo to start</p>
                                <div className="flex gap-4">
                                    <button 
                                        onClick={() => setActiveCamera('base')}
                                        className="flex flex-col items-center justify-center w-24 h-24 bg-slate-800 rounded-2xl border-2 border-slate-700 hover:border-purple-500 hover:bg-slate-700 transition-all group"
                                    >
                                        <i className="fa-solid fa-camera text-2xl text-purple-400 group-hover:scale-110 transition-transform mb-2"></i>
                                        <span className="text-xs text-slate-300 font-bold">Camera</span>
                                    </button>
                                    <label className="flex flex-col items-center justify-center w-24 h-24 bg-slate-800 rounded-2xl border-2 border-slate-700 hover:border-pink-500 hover:bg-slate-700 transition-all group cursor-pointer">
                                        <i className="fa-solid fa-upload text-2xl text-pink-400 group-hover:scale-110 transition-transform mb-2"></i>
                                        <span className="text-xs text-slate-300 font-bold">Upload</span>
                                        <input type="file" className="hidden" onChange={(e) => handleUpload(e, 'base')} accept="image/*" />
                                    </label>
                                </div>
                            </div>
                        )}
                        
                        {loadingState.active && <LoadingOverlay message={loadingState.message} progress={loadingState.progress} />}
                        
                        {explanation && (
                            <div className="absolute bottom-4 left-4 right-4 bg-black/80 backdrop-blur text-white p-3 rounded-lg text-sm border-l-4 border-pink-500 animate-slide-in-up">
                                <span className="font-bold text-pink-400 block mb-1">Stylist Note:</span>
                                {explanation}
                            </div>
                        )}
                    </div>

                    <div className="flex gap-2 mt-4 overflow-x-auto pb-2 custom-scrollbar">
                         <button onClick={() => transformImage('outfit')} disabled={!originalImage || loadingState.active || !!apiError} className="bg-slate-700 hover:bg-pink-600 text-white px-4 py-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50">
                            <i className="fa-solid fa-wand-magic-sparkles mr-2"></i>New Outfit
                         </button>
                         <button onClick={() => transformImage('hair')} disabled={!originalImage || loadingState.active || !!apiError} className="bg-slate-700 hover:bg-purple-600 text-white px-4 py-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50">
                            <i className="fa-solid fa-scissors mr-2"></i>New Hair
                         </button>
                         <button onClick={rateStyle} disabled={!originalImage || loadingState.active || !!apiError} className="bg-slate-700 hover:bg-yellow-600 text-white px-4 py-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50">
                            <i className="fa-solid fa-star mr-2"></i>Rate Style
                         </button>
                         <button onClick={analyzeLighting} disabled={!originalImage || loadingState.active || !!apiError} className="bg-slate-700 hover:bg-cyan-600 text-white px-4 py-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50">
                            <i className="fa-solid fa-sun mr-2"></i>Lighting
                         </button>
                         <button onClick={() => { setResultImage(null); setRatingData(null); setExplanation(null); setLightingData(null); setApiError(null); }} disabled={!resultImage} className="bg-slate-700 hover:bg-red-500 text-white px-4 py-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50">
                             Reset
                         </button>
                    </div>
                </div>

                {/* Lighting Results */}
                {lightingData && (
                    <div className="bg-slate-800 p-6 rounded-3xl border border-slate-700 shadow-xl animate-fade-in-up">
                         <div className="flex items-center justify-between mb-4">
                            <h3 className="text-lg font-bold text-white"><i className="fa-solid fa-lightbulb text-cyan-400 mr-2"></i>Lighting Analysis</h3>
                            <span className="text-cyan-200 text-sm bg-cyan-900/50 px-2 py-1 rounded">{lightingData.condition}</span>
                        </div>
                        <p className="text-slate-300 text-sm mb-4">{lightingData.advice}</p>
                        <div>
                            <p className="text-xs text-slate-400 uppercase font-bold tracking-wider mb-2">Recommended Colors</p>
                            <div className="flex gap-2">
                                {lightingData.recommendedColors.map((color, i) => (
                                    <div key={i} className="flex flex-col items-center">
                                        <div className="w-10 h-10 rounded-full border border-slate-500 shadow-md" style={{ backgroundColor: color }}></div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {/* Rating Results */}
                {ratingData && (
                    <div className="bg-slate-800 p-6 rounded-3xl border border-slate-700 shadow-xl animate-fade-in-up">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-lg font-bold text-white">Style Report</h3>
                            <div className={`text-2xl font-black ${ratingData.score > 80 ? 'text-green-400' : ratingData.score > 50 ? 'text-yellow-400' : 'text-red-400'}`}>
                                {ratingData.score}/100
                            </div>
                        </div>
                        <p className="text-slate-300 italic mb-4 border-l-2 border-slate-500 pl-3">"{ratingData.critique}"</p>
                        <div className="space-y-2">
                            {ratingData.tips.map((tip, i) => (
                                <div key={i} className="flex items-center justify-between bg-slate-900/50 p-3 rounded-lg text-sm text-slate-200">
                                    <span><i className="fa-solid fa-lightbulb text-yellow-500 mr-2"></i>{tip}</span>
                                    <button onClick={() => dismissTip(i)} className="text-slate-500 hover:text-red-400"><i className="fa-solid fa-times"></i></button>
                                </div>
                            ))}
                        </div>
                        {ratingData.tips.length > 0 && (
                            <button onClick={() => transformImage('refine', ratingData.tips)} disabled={loadingState.active || !!apiError} className="w-full mt-4 bg-gradient-to-r from-blue-600 to-cyan-600 text-white py-2 rounded-xl font-bold hover:opacity-90">
                                Apply Improvements
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Right: Tools & Customization */}
            <div className="flex-1 flex flex-col gap-6">
                
                {/* Hair Color */}
                <div className="bg-slate-800 p-6 rounded-3xl border border-slate-700 shadow-xl">
                    <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Hair Color Studio</h3>
                    <div className="grid grid-cols-4 gap-3">
                        {HAIR_COLORS.map(c => (
                            <button 
                                key={c.name} 
                                onClick={() => transformImage('hair', c.name)}
                                disabled={!originalImage || loadingState.active || !!apiError}
                                className="flex flex-col items-center gap-1 group"
                            >
                                <div className="w-10 h-10 rounded-full border-2 border-slate-600 group-hover:border-white transition-all shadow-lg" style={{ backgroundColor: c.hex }}></div>
                                <span className="text-[10px] text-slate-400 group-hover:text-white">{c.name}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Outfit Recolor */}
                <div className="bg-slate-800 p-6 rounded-3xl border border-slate-700 shadow-xl">
                    <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Outfit Palette</h3>
                    <div className="flex flex-wrap gap-2">
                        {COLOR_PALETTES.map(palette => (
                            <button
                                key={palette.name}
                                onClick={() => transformImage('recolor', palette)}
                                disabled={!originalImage || loadingState.active || !!apiError}
                                className="px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded-full text-xs text-white border border-slate-600 flex items-center gap-2"
                            >
                                <div className="flex -space-x-1">
                                    {palette.colors.map(c => <div key={c} className="w-2 h-2 rounded-full" style={{ backgroundColor: c }}></div>)}
                                </div>
                                {palette.name}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Virtual Closet (Try-on) */}
                <div className="bg-slate-800 p-6 rounded-3xl border border-slate-700 shadow-xl">
                     <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Virtual Closet</h3>
                     
                     <div className="flex gap-2 mb-4">
                        {['general', 'top', 'bottom', 'shoes'].map(cat => (
                            <button 
                                key={cat} 
                                onClick={() => setGarmentCategory(cat as any)}
                                className={`px-3 py-1 rounded-lg text-xs font-bold capitalize ${garmentCategory === cat ? 'bg-purple-600 text-white' : 'bg-slate-700 text-slate-400'}`}
                            >
                                {cat}
                            </button>
                        ))}
                     </div>

                     <div className="flex items-center gap-4">
                        <div className="w-24 h-24 bg-slate-900 rounded-xl border border-slate-600 flex items-center justify-center relative overflow-hidden group">
                            {garmentImage ? (
                                <img src={`data:image/jpeg;base64,${garmentImage}`} className="w-full h-full object-cover" />
                            ) : (
                                <i className="fa-solid fa-shirt text-slate-600 text-2xl"></i>
                            )}
                            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-opacity">
                                <label className="cursor-pointer text-xs text-white mb-2 hover:text-purple-300">
                                    Upload Garment
                                    <input type="file" className="hidden" onChange={(e) => handleUpload(e, 'garment')} accept="image/*" />
                                </label>
                                <button onClick={() => setActiveCamera('garment')} className="text-xs text-white hover:text-purple-300">Camera</button>
                            </div>
                        </div>
                        <div className="flex-1">
                            <p className="text-xs text-slate-400 mb-2">Upload a garment photo to try it on.</p>
                            <button 
                                onClick={() => transformImage('try_on')}
                                disabled={!originalImage || !garmentImage || loadingState.active || !!apiError}
                                className="w-full bg-gradient-to-r from-pink-600 to-purple-600 text-white py-2 rounded-xl font-bold shadow-lg hover:opacity-90 disabled:opacity-50"
                            >
                                Try On Garment
                            </button>
                        </div>
                     </div>
                </div>

            </div>
            
            <VoiceControl onCommand={handleVoiceCommand} hints={["Rate my style", "Change hair to blonde", "Recolor outfit pastel", "Analyze lighting"]} />
        </div>
    );
}

// --- Main App Component ---

function App() {
  const [activeTab, setActiveTab] = useState<'live' | 'photo'>('live');

  return (
    <div className="w-full h-screen bg-slate-950 flex flex-col">
      {/* Header / Nav */}
      <div className="flex items-center justify-between px-6 py-4 bg-slate-900 border-b border-slate-800">
        <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-purple-500 to-pink-500 rounded-lg flex items-center justify-center">
                <i className="fa-solid fa-wand-magic-sparkles text-white text-sm"></i>
            </div>
            <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-slate-400">AI Stylist</h1>
        </div>
        
        <div className="flex bg-slate-800 rounded-xl p-1 border border-slate-700">
            <button 
                onClick={() => setActiveTab('live')}
                className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'live' ? 'bg-slate-700 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}
            >
                <i className="fa-solid fa-video mr-2"></i>Live Mirror
            </button>
            <button 
                onClick={() => setActiveTab('photo')}
                className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'photo' ? 'bg-slate-700 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}
            >
                <i className="fa-solid fa-image mr-2"></i>Photo Advisor
            </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden relative">
          {activeTab === 'live' ? <LiveStylist /> : <PhotoAnalysis />}
      </div>
    </div>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(<App />);