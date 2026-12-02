/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  FileText, 
  Sparkles, 
  AlertTriangle, 
  CheckCircle2, 
  HelpCircle, 
  TrendingDown, 
  TrendingUp, 
  DollarSign, 
  ShieldAlert, 
  RefreshCw, 
  Copy, 
  Check, 
  Download, 
  Search,
  Upload,
  FileSpreadsheet,
  Info,
  X,
  Lightbulb,
  ArrowRight,
  Zap,
  Target,
  BarChart3,
  PieChart as PieChartIcon,
  CheckCircle,
  RotateCcw,
  Share2,
  ChevronDown,
  ChevronUp,
  BookmarkCheck,
  TrendingUp as LineChartIcon,
  LogIn,
  LogOut,
  User as UserIcon,
  Database,
  Activity
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, googleProvider, signInWithPopup, signOut, onAuthStateChanged, User, testFirestoreConnection, handleFirestoreError, OperationType } from './firebase';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  setDoc,
  deleteDoc, 
  doc 
} from 'firebase/firestore';
import { PerformanceEvaluationDashboard } from './components/PerformanceEvaluationDashboard';

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-900 text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-950 border border-rose-800 rounded-2xl p-6 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
            <h2 className="text-lg font-bold text-white">Something went wrong</h2>
            <p className="text-xs text-slate-400 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface Transaction {
  date: string;
  description: string;
  amount: number;
  category: string;
  flag: string; // 'yes' | 'no' | 'uncertain'
  reason: string;
}

interface SpendingCategory {
  category: string;
  totalAmount: number;
  percentage: number;
  description: string;
}

interface DailySpend {
  date: string;
  amount: number;
}

interface Overview {
  totalSpent: number;
  totalIncome: number;
  netFlow: number;
  flaggedCount: number;
  uncertainCount: number;
  riskAssessment: string;
}

interface AnalysisResult {
  overview?: Overview;
  spendingSummary?: SpendingCategory[];
  dailySpends?: DailySpend[];
  transactions?: Transaction[];
}

interface SpendingSuggestion {
  id?: string;
  category: string;
  currentSpend: number;
  actionableAdvice: string;
  difficulty: string;
  estimatedSavings: number;
}

interface SuggestionsResult {
  potentialMonthlySavings: number;
  suggestions: SpendingSuggestion[];
}

interface MonitoredGoal {
  id: string;
  userId?: string;
  category: string;
  actionableAdvice: string;
  estimatedSavings: number;
  timestamp: string;
}

const SAMPLE_STATEMENT = `ACCOUNT HOLDER: JOHN DOE
ACCOUNT NUMBER: XXXX-4921-8812
STATEMENT PERIOD: OCT 2023 - NOV 2023
BRANCH: METROPOLITAN MAIN

01/10/2023 | SALARY DIRECT DEPOSIT - ACME CORP | +4500.00
02/10/2023 | WHOLE FOODS MARKET #482 | -142.50
03/10/2023 | SHELL OIL 92841 | -45.00
04/10/2023 | NETFLIX.COM SUBSCRIPTION | -15.99
05/10/2023 | ATM WITHDRAWAL - LAS VEGAS NV | -800.00
06/10/2023 | CRYPTO.COM PURCHASE (OFFSHORE) | -1500.00
08/10/2023 | STARBUCKS COFFEE #124 | -6.45
10/10/2023 | UNKNOWN WIRE TRANSFER - ZURICH SWITZERLAND | -2500.00
12/10/2023 | UBER TRIP #8392 | -24.50
14/10/2023 | AMAZON.COM*G93K1 | -189.00
15/10/2023 | OVERFEE BANK CHARGE | -35.00
18/10/2023 | LOCAL GROCER MART | -54.20
20/10/2023 | SPOTIFY USA | -10.99
22/10/2023 | PAYPAL TRANSFER TO UNKNOWN USER | -650.00
25/10/2023 | ELECTRICITY UTILITY BILL | -120.40
28/10/2023 | RENT PAYMENT - LANDLORD LLC | -1400.00`;

const WITTY_MESSAGES = [
  "Consulting financial gurus who drink tap water...",
  "Calculating how many lattes you bought instead of a mansion...",
  "Hunting down silent subscription vampires...",
  "Teaching your wallet how to hold its breath...",
  "Analyzing your inner consumer discipline...",
  "Running algorithms on your impulsive online shopping urges...",
  "Drafting a stern letter to your credit card statement..."
];

const CATEGORY_COLORS = [
  '#6366f1', // Indigo
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#3b82f6', // Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#f43f5e', // Rose
  '#06b6d4', // Cyan
  '#8b5cf6', // Violet
];

export default function App() {
  return (
    <AppErrorBoundary>
      <StatementSummariserApp />
    </AppErrorBoundary>
  );
}

function StatementSummariserApp() {
  const [activePage, setActivePage] = useState<'main' | 'performance-evaluation'>(() =>
    window.location.hash === '#/performance-evaluation' ? 'performance-evaluation' : 'main'
  );
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dbConnected, setDbConnected] = useState(false);

  const [statementText, setStatementText] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{ name: string; size: number; type: string; base64: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Initializing cyclical document analysis...');
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  
  const [showRetryModal, setShowRetryModal] = useState(false);

  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [wittyIndex, setWittyIndex] = useState(0);
  const [suggestionsResult, setSuggestionsResult] = useState<SuggestionsResult | null>(null);
  const [showSuggestionsModal, setShowSuggestionsModal] = useState(false);
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<{ [key: string]: boolean }>({});
  
  const [monitoredGoals, setMonitoredGoals] = useState<MonitoredGoal[]>([]);
  const [isCollapsibleOpen, setIsCollapsibleOpen] = useState(true);
  const [copiedShare, setCopiedShare] = useState(false);

  const [filterFlag, setFilterFlag] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedJson, setCopiedJson] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync URL hash for Performance Evaluation page navigation
  useEffect(() => {
    const onHashChange = () => {
      setActivePage(window.location.hash === '#/performance-evaluation' ? 'performance-evaluation' : 'main');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateToPage = (page: 'main' | 'performance-evaluation') => {
    window.location.hash = page === 'performance-evaluation' ? '#/performance-evaluation' : '#/';
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Initialize Auth & Firestore Connection check
  useEffect(() => {
    testFirestoreConnection().then(ok => setDbConnected(ok));

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Sync monitored goals from Firestore when user is authenticated, otherwise localStorage
  useEffect(() => {
    if (user) {
      const q = query(collection(db, 'monitoredGoals'), where('userId', '==', user.uid));
      const unsubscribeGoals = onSnapshot(q, (snapshot) => {
        const goals: MonitoredGoal[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          goals.push({
            id: docSnap.id,
            userId: data.userId,
            category: data.category,
            actionableAdvice: data.actionableAdvice,
            estimatedSavings: data.estimatedSavings,
            timestamp: data.timestamp
          });
        });
        setMonitoredGoals(goals);
      }, (err) => {
        console.error('Error fetching monitored goals from Firestore:', err);
      });
      return () => unsubscribeGoals();
    } else {
      const saved = localStorage.getItem('statement_summariser_monitored_goals');
      if (saved) {
        try {
          setMonitoredGoals(JSON.parse(saved));
        } catch (e) {
          console.error(e);
        }
      } else {
        setMonitoredGoals([]);
      }
    }
  }, [user]);

  const handleGoogleLogin = async () => {
    try {
      setError(null);
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setError(err.message || 'Failed to sign in with Google.');
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setResult(null);
      setSuggestionsResult(null);
    } catch (err: any) {
      setError(err.message || 'Failed to sign out.');
    }
  };

  // Cycle witty messages during suggestions loading (every 10 seconds)
  useEffect(() => {
    let interval: any;
    if (suggestionsLoading) {
      interval = setInterval(() => {
        setWittyIndex((prev) => (prev + 1) % WITTY_MESSAGES.length);
      }, 10000);
    } else {
      setWittyIndex(0);
    }
    return () => clearInterval(interval);
  }, [suggestionsLoading]);

  const handleLoadSample = () => {
    setStatementText(SAMPLE_STATEMENT);
    setUploadedFile(null);
    setError(null);
    setSuggestionsResult(null);
    setShowRetryModal(false);
  };

  const handleClear = () => {
    setStatementText('');
    setUploadedFile(null);
    setResult(null);
    setError(null);
    setSuggestionsResult(null);
    setShowRetryModal(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const optimizeImage = (file: File): Promise<{ base64: string; mimeType: string }> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onerror = () => {
        resolve({ base64: '', mimeType: 'image/jpeg' });
      };
      reader.onload = () => {
        const rawResult = reader.result as string;
        const img = new Image();
        img.onerror = () => {
          const rawBase64 = rawResult.split(',')[1] || '';
          resolve({ base64: rawBase64, mimeType: file.type || 'image/jpeg' });
        };
        img.onload = () => {
          try {
            const maxDim = 2048;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              const rawBase64 = rawResult.split(',')[1] || '';
              return resolve({ base64: rawBase64, mimeType: file.type || 'image/jpeg' });
            }
            ctx.drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
            const base64 = dataUrl.split(',')[1] || '';
            resolve({ base64, mimeType: 'image/jpeg' });
          } catch {
            const rawBase64 = rawResult.split(',')[1] || '';
            resolve({ base64: rawBase64, mimeType: file.type || 'image/jpeg' });
          }
        };
        img.src = rawResult;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validExtensions = ['.txt', '.csv', '.xlsx', '.xls', '.pdf', '.jpg', '.jpeg', '.png', '.webp', '.avif', '.bmp'];
    const fileName = file.name.toLowerCase();
    const isImage = file.type.startsWith('image/') || 
      fileName.endsWith('.jpg') || 
      fileName.endsWith('.jpeg') || 
      fileName.endsWith('.png') || 
      fileName.endsWith('.webp') || 
      fileName.endsWith('.avif') ||
      fileName.endsWith('.bmp');

    const isValid = validExtensions.some(ext => fileName.endsWith(ext)) || 
      file.type.includes('pdf') || 
      isImage || 
      file.type.includes('sheet') || 
      file.type.includes('excel') || 
      file.type.includes('csv') ||
      file.type.includes('text');

    if (!isValid) {
      setError('Please upload a valid document (.pdf, .xlsx, .xls, .csv, .txt) or image (.jpg, .jpeg, .png, .webp).');
      return;
    }

    if (isImage) {
      try {
        const { base64, mimeType } = await optimizeImage(file);
        if (!base64) {
          setError('Failed to process image file.');
          return;
        }
        setUploadedFile({
          name: file.name,
          size: file.size,
          type: mimeType,
          base64
        });
        setStatementText('');
        setError(null);
        setSuggestionsResult(null);
        setShowRetryModal(false);
      } catch {
        setError('Failed to process uploaded image.');
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const base64String = (reader.result as string).split(',')[1];
      setUploadedFile({
        name: file.name,
        size: file.size,
        type: file.type || (fileName.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
        base64: base64String
      });
      setStatementText('');
      setError(null);
      setSuggestionsResult(null);
      setShowRetryModal(false);
    };
    reader.onerror = () => {
      setError('Failed to read uploaded file.');
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyse = async () => {
    if (!statementText.trim() && !uploadedFile) {
      setError('Please paste statement text or upload a document or image file before running analysis.');
      return;
    }

    setError(null);
    setLoading(true);
    setLoadingMessage('Initializing cyclical document analysis...');
    setLoadingProgress(5);
    setSuggestionsResult(null);
    setShowRetryModal(false);

    try {
      const resolvedStatementName = uploadedFile
        ? uploadedFile.name
        : statementText.trim() === SAMPLE_STATEMENT.trim()
          ? 'Sample Statement'
          : 'Pasted Statement';

      const payload: any = {
        statementName: resolvedStatementName,
      };
      if (uploadedFile) {
        payload.fileData = uploadedFile.base64;
        payload.mimeType = uploadedFile.type;
      } else {
        payload.statementText = statementText;
      }

      let data: any = null;

      // Attempt 1: SSE Streaming endpoint for real-time progress
      try {
        const response = await fetch('/api/analyze-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          throw new Error(`Streaming failed with status: ${response.status}`);
        }

        const reader = response.body?.getReader();
        if (!reader) throw new Error('Readable stream not supported.');
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const jsonStr = line.slice(6).trim();
              if (!jsonStr) continue;
              const msg = JSON.parse(jsonStr);
              if (msg.error) {
                throw new Error(msg.error);
              }
              if (msg.type === 'progress') {
                setLoadingMessage(msg.message);
                setLoadingProgress(Math.round((msg.cycle / msg.total) * 100));
              }
              if (msg.type === 'complete') {
                data = msg.result;
              }
            }
          }
        }
      } catch (streamErr: any) {
        console.warn('Stream processing issue, falling back to direct analysis endpoint:', streamErr);
        setLoadingMessage('Processing statement analysis...');
        setLoadingProgress(50);

        // Attempt 2: Direct POST /api/analyze fallback (resilient to SSE connection dropouts)
        const directRes = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!directRes.ok) {
          let errText = 'Analysis request failed.';
          try {
            const errJson = await directRes.json();
            errText = errJson.error || errText;
          } catch {
            errText = `Server error (${directRes.status})`;
          }
          throw new Error(errText);
        }

        data = await directRes.json();
      }

      if (!data) {
        throw new Error('Analysis completed without returning transaction data.');
      }

      const txs = data.transactions || [];
      if (txs.length === 0) {
        setShowRetryModal(true);
      }
      setResult(data);

      // Persist calculated Precision, Recall & F1 evaluation record to Firestore for all users
      if (data.evalMetrics && data.evalMetrics.id) {
        try {
          await setDoc(doc(db, 'performanceEvaluations', data.evalMetrics.id), data.evalMetrics);
        } catch (evalErr) {
          try {
            handleFirestoreError(evalErr, OperationType.CREATE, 'performanceEvaluations');
          } catch {
            console.error('Failed to store evaluation metrics in Firestore:', evalErr);
          }
        }
      }

      if (user) {
        try {
          await addDoc(collection(db, 'analyses'), {
            userId: user.uid,
            statementName: resolvedStatementName,
            overview: data.overview || {},
            spendingSummary: data.spendingSummary || [],
            transactions: data.transactions || [],
            timestamp: new Date().toISOString()
          });
        } catch (saveErr) {
          console.error('Failed to save analysis to Firestore:', saveErr);
        }
      }
    } catch (err: any) {
      console.error('Analysis error:', err);
      const msg = err.message || String(err);
      if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('failed to fetch')) {
        setError('Network connection interrupted while processing. Please try again or upload a clearer file.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
      setLoadingProgress(100);
    }
  };

  const handleFetchSuggestions = async () => {
    if (!result) return;
    setSuggestionsLoading(true);
    try {
      const res = await fetch('/api/suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ analysisResult: result }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch suggestions.');
      
      const enriched = {
        ...data,
        suggestions: (data.suggestions || []).map((s: any, idx: number) => ({
          ...s,
          id: `sug_${idx}_${Date.now()}`
        }))
      };

      setSuggestionsResult(enriched);
      setSelectedSuggestionIds({});
      setShowSuggestionsModal(true);
    } catch (err: any) {
      setError(err.message || 'Failed to generate spending reduction suggestions.');
    } finally {
      setSuggestionsLoading(false);
    }
  };

  const handleToggleCheckbox = (id: string) => {
    setSelectedSuggestionIds(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const handleMonitorSelected = async () => {
    if (!suggestionsResult) return;
    const toMonitor = suggestionsResult.suggestions.filter(s => selectedSuggestionIds[s.id!]);
    if (toMonitor.length === 0) return;

    if (user) {
      try {
        for (const s of toMonitor) {
          await addDoc(collection(db, 'monitoredGoals'), {
            userId: user.uid,
            category: s.category,
            actionableAdvice: s.actionableAdvice,
            estimatedSavings: s.estimatedSavings,
            timestamp: new Date().toISOString()
          });
        }
        setShowSuggestionsModal(false);
      } catch (err: any) {
        console.error('Error saving monitored goals to Firestore:', err);
        setError('Failed to save monitored goals to database.');
      }
    } else {
      // LocalStorage fallback for unauthenticated POC visitors
      const newGoals: MonitoredGoal[] = toMonitor.map(s => ({
        id: s.id || `goal_${Date.now()}_${Math.random()}`,
        category: s.category,
        actionableAdvice: s.actionableAdvice,
        estimatedSavings: s.estimatedSavings,
        timestamp: new Date().toISOString()
      }));
      const existingIds = new Set(monitoredGoals.map(g => g.actionableAdvice));
      const uniqueNew = newGoals.filter(g => !existingIds.has(g.actionableAdvice));
      const updated = [...monitoredGoals, ...uniqueNew];
      setMonitoredGoals(updated);
      localStorage.setItem('statement_summariser_monitored_goals', JSON.stringify(updated));
      setShowSuggestionsModal(false);
    }
  };

  const handleRemoveMonitoredGoal = async (id: string) => {
    if (user) {
      try {
        await deleteDoc(doc(db, 'monitoredGoals', id));
      } catch (err: any) {
        console.error('Error deleting monitored goal from Firestore:', err);
        setError('Failed to delete monitored goal from database.');
      }
    } else {
      const updated = monitoredGoals.filter(g => g.id !== id);
      setMonitoredGoals(updated);
      localStorage.setItem('statement_summariser_monitored_goals', JSON.stringify(updated));
    }
  };

  const runningTotalMonitoredSavings = monitoredGoals.reduce((acc, curr) => acc + (curr.estimatedSavings || 0), 0);

  const transactions = result?.transactions || [];
  
  const spendingSummaryData = result?.spendingSummary && result.spendingSummary.length > 0
    ? result.spendingSummary
    : (() => {
        const map: { [cat: string]: number } = {};
        let total = 0;
        transactions.forEach(tx => {
          if ((tx.amount || 0) < 0) {
            const amt = Math.abs(tx.amount);
            map[tx.category || 'General'] = (map[tx.category || 'General'] || 0) + amt;
            total += amt;
          }
        });
        return Object.entries(map).map(([category, totalAmount]) => ({
          category,
          totalAmount,
          percentage: total > 0 ? (totalAmount / total) * 100 : 0,
          description: 'Outflow category'
        }));
      })();

  const dailySpendsData = result?.dailySpends && result.dailySpends.length > 0 
    ? result.dailySpends 
    : (() => {
        const map: { [date: string]: number } = {};
        transactions.forEach(tx => {
          if ((tx.amount || 0) < 0) {
            const dKey = tx.date || 'Unknown';
            map[dKey] = (map[dKey] || 0) + Math.abs(tx.amount);
          }
        });
        return Object.entries(map).map(([date, amount]) => ({ date, amount }));
      })();

  const filteredTransactions = transactions.filter((tx) => {
    const matchesFilter = 
      filterFlag === 'all' || 
      (filterFlag === 'yes' && tx.flag?.toLowerCase() === 'yes') ||
      (filterFlag === 'uncertain' && tx.flag?.toLowerCase() === 'uncertain') ||
      (filterFlag === 'no' && tx.flag?.toLowerCase() === 'no');

    const matchesSearch = 
      (tx.description || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (tx.category || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (tx.reason || '').toLowerCase().includes(searchQuery.toLowerCase());

    return matchesFilter && matchesSearch;
  });

  const handleCopyJson = () => {
    if (!result) return;
    navigator.clipboard.writeText(JSON.stringify(result, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2000);
  };

  const handleExportCsv = () => {
    if (!result || !result.transactions) return;
    const headers = ['Date', 'Description', 'Amount', 'Category', 'Flag', 'Reason'];
    const rows = result.transactions.map(t => [
      `"${t.date || ''}"`,
      `"${(t.description || '').replace(/"/g, '""')}"`,
      t.amount || 0,
      `"${t.category || ''}"`,
      `"${t.flag || ''}"`,
      `"${(t.reason || '').replace(/"/g, '""')}"`
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'statement_risk_analysis.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShareWhatsApp = () => {
    if (!suggestionsResult) return;
    const text = `My AI Spending Reduction Plan:\nPotential Savings: $${suggestionsResult.potentialMonthlySavings.toFixed(2)}/mo\n` +
      suggestionsResult.suggestions.map(s => `- ${s.category}: Save $${s.estimatedSavings}/mo (${s.actionableAdvice})`).join('\n');
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  };

  const handleShareGmail = () => {
    if (!suggestionsResult) return;
    const subject = 'My AI Spending Reduction Plan';
    const body = `Here is my AI Spending Reduction Plan:\nPotential Savings: $${suggestionsResult.potentialMonthlySavings.toFixed(2)}/mo\n\n` +
      suggestionsResult.suggestions.map(s => `- ${s.category}: Save $${s.estimatedSavings}/mo\n  ${s.actionableAdvice}`).join('\n\n');
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, '_blank');
  };

  const handleCopyShare = () => {
    if (!suggestionsResult) return;
    const text = `My AI Spending Reduction Plan:\nPotential Savings: $${suggestionsResult.potentialMonthlySavings.toFixed(2)}/mo\n` +
      suggestionsResult.suggestions.map(s => `- ${s.category}: Save $${s.estimatedSavings}/mo (${s.actionableAdvice})`).join('\n');
    navigator.clipboard.writeText(text);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  };

  const renderDonutChart = () => {
    if (!spendingSummaryData || spendingSummaryData.length === 0) return null;
    const total = spendingSummaryData.reduce((acc, curr) => acc + Math.abs(curr.totalAmount || 0), 0);
    if (total === 0) return null;

    let cumulativePercent = 0;
    const radius = 80;
    const circumference = 2 * Math.PI * radius;

    return (
      <div className="flex flex-col sm:flex-row items-center gap-6">
        <div className="relative w-48 h-48 flex items-center justify-center shrink-0">
          <svg className="w-full h-full transform -rotate-90" viewBox="0 0 200 200">
            <circle
              cx="100"
              cy="100"
              r={radius}
              fill="transparent"
              stroke="#1e293b"
              strokeWidth="28"
            />
            {spendingSummaryData.map((cat, idx) => {
              const amount = Math.abs(cat.totalAmount || 0);
              const percent = amount / total;
              const strokeDasharray = `${percent * circumference} ${circumference}`;
              const strokeDashoffset = -cumulativePercent * circumference;
              cumulativePercent += percent;
              const color = CATEGORY_COLORS[idx % CATEGORY_COLORS.length];

              return (
                <circle
                  key={idx}
                  cx="100"
                  cy="100"
                  r={radius}
                  fill="transparent"
                  stroke={color}
                  strokeWidth="28"
                  strokeDasharray={strokeDasharray}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-all duration-500 hover:opacity-90"
                />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
            <span className="text-[10px] uppercase font-bold text-slate-400">Total Spend</span>
            <span className="text-lg font-extrabold font-mono text-white">${(result?.overview?.totalSpent ?? 0).toFixed(0)}</span>
          </div>
        </div>

        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
          {spendingSummaryData.map((cat, idx) => {
            const color = CATEGORY_COLORS[idx % CATEGORY_COLORS.length];
            return (
              <div key={idx} className="flex items-center justify-between text-xs bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
                <div className="flex items-center gap-2 truncate">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: color }}></span>
                  <span className="font-medium text-slate-300 truncate" title={cat.category}>{cat.category}</span>
                </div>
                <div className="font-mono font-bold text-white shrink-0 ml-2">
                  ${Math.abs(cat.totalAmount || 0).toFixed(0)} <span className="text-[10px] text-slate-400">({(cat.percentage || 0).toFixed(0)}%)</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderDailyLineGraph = () => {
    if (!dailySpendsData || dailySpendsData.length === 0) {
      return (
        <div className="text-center py-8 text-slate-500 text-xs">
          No daily breakdown available for this ledger.
        </div>
      );
    }

    const maxAmount = Math.max(...dailySpendsData.map(d => Math.abs(d.amount || 0)), 1);
    const width = 600;
    const height = 180;
    const padding = 30;

    const points = dailySpendsData.map((d, index) => {
      const x = padding + (index / (dailySpendsData.length > 1 ? dailySpendsData.length - 1 : 1)) * (width - 2 * padding);
      const y = height - padding - ((Math.abs(d.amount || 0) / maxAmount) * (height - 2 * padding));
      return { x, y, ...d };
    });

    const pathD = points.reduce((acc, pt, i) => (i === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`), '');

    return (
      <div className="space-y-4">
        <div className="w-full overflow-x-auto">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-48 overflow-visible">
            <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="#334155" strokeWidth="1" strokeDasharray="4 4" />
            <line x1={padding} y1={padding} x2={width - padding} y2={padding} stroke="#334155" strokeWidth="1" strokeDasharray="4 4" />

            <path
              d={pathD}
              fill="none"
              stroke="#818cf8"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {points.map((pt, idx) => (
              <g key={idx} className="group cursor-pointer">
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="5"
                  className="fill-indigo-500 stroke-slate-950 stroke-2 transition-all group-hover:scale-125"
                />
                <foreignObject x={Math.max(0, pt.x - 45)} y={Math.max(0, pt.y - 40)} width="90" height="35" className="opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none overflow-visible">
                  <div className="bg-slate-800 text-white text-[10px] font-mono py-1 px-1.5 rounded shadow-lg text-center border border-slate-700 whitespace-nowrap">
                    {pt.date}: ${Math.abs(pt.amount || 0).toFixed(0)}
                  </div>
                </foreignObject>
              </g>
            ))}
          </svg>
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 px-2">
          {dailySpendsData.map((d, i) => (
            <span key={i} className="truncate max-w-[60px] text-center" title={d.date}>{d.date}</span>
          ))}
        </div>
      </div>
    );
  };

  if (activePage === 'performance-evaluation') {
    return <PerformanceEvaluationDashboard onBack={() => navigateToPage('main')} />;
  }

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans selection:bg-indigo-500 selection:text-white pb-12">
      {/* Modern Header with Graphical Elements & Google Auth */}
      <header className="relative overflow-hidden bg-slate-950 border-b border-slate-800">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(120,119,198,0.3),rgba(255,255,255,0))]"></div>
        
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 relative z-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <ShieldAlert className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white flex items-center gap-2">
                  Statement Summariser
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">POC DASHBOARD</span>
                </h1>
                <p className="text-xs sm:text-sm text-slate-400">Intelligent Ledger Parsing & Cloud DB Persistence</p>
              </div>
            </div>

            {/* Status & Auth Badges */}
            <div className="flex items-center gap-3 overflow-x-auto pb-2 md:pb-0">
              <div className="bg-slate-900/80 backdrop-blur-md border border-slate-800 rounded-xl px-4 py-2 flex items-center gap-3 shrink-0 shadow-inner">
                <div className={`w-2.5 h-2.5 rounded-full ${dbConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`}></div>
                <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Firestore Cloud</span>
                </div>
              </div>

              {authLoading ? (
                <div className="text-xs text-slate-400 px-4 py-2">Loading...</div>
              ) : user ? (
                <div className="bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-xl px-4 py-2 flex items-center gap-3 shrink-0">
                  {user.photoURL ? (
                    <img src={user.photoURL} alt={user.displayName || 'User'} className="w-7 h-7 rounded-full border border-indigo-500/40" />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-xs">
                      {user.email?.[0].toUpperCase() || 'U'}
                    </div>
                  )}
                  <div className="text-left">
                    <div className="text-xs font-bold text-white truncate max-w-[120px]">{user.displayName || user.email}</div>
                    <div className="text-[10px] text-emerald-400 font-medium">Cloud Synced</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="ml-2 p-1.5 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                    title="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl shadow-lg transition-all cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Sign In for Cloud Sync</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        {!user && (
          <div className="mb-8 p-4 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-300 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-md">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4" />
              </div>
              <div className="text-xs">
                <span className="font-bold text-white block mb-0.5">POC Mode Active (Instant Access)</span>
                You can analyze statements and test features immediately. Sign in with Google anytime above to store your monitored savings goals permanently in the cloud database.
              </div>
            </div>
            <button
              type="button"
              onClick={handleGoogleLogin}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-all shrink-0 cursor-pointer"
            >
              Sign In with Google
            </button>
          </div>
        )}

        {/* Input Card */}
        <div className="bg-slate-900/90 backdrop-blur-xl rounded-2xl border border-slate-800 shadow-xl p-6 sm:p-8 mb-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/5 rounded-full blur-3xl pointer-events-none"></div>

          <div className="max-w-3xl mb-6 relative z-10">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white mb-2">
              Upload Statement or Paste Data
            </h2>
            <p className="text-slate-400 text-sm leading-relaxed">
              Upload any bank statement file or paste raw text. Large statements are automatically processed in multi-pass cycles with real-time progress indicators.
            </p>
          </div>

          <div className="space-y-6 relative z-10">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              <div className="md:col-span-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv,.xlsx,.xls,.pdf,.jpg,.jpeg,.png,.webp,.avif,application/pdf,image/*,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleFileChange}
                  className="hidden"
                  id="statement-file-input"
                />
                <label
                  htmlFor="statement-file-input"
                  className={`border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer transition-all ${
                    uploadedFile 
                      ? 'border-indigo-500/50 bg-indigo-950/40 text-indigo-200' 
                      : 'border-slate-800 hover:border-indigo-500/40 bg-slate-950/50 hover:bg-slate-950 text-slate-400'
                  }`}
                >
                  {uploadedFile ? (
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                        {uploadedFile.name.endsWith('.pdf') ? <FileText className="w-5 h-5" /> : uploadedFile.type.startsWith('image/') ? <FileText className="w-5 h-5 text-purple-400" /> : <FileSpreadsheet className="w-5 h-5" />}
                      </div>
                      <div className="text-left">
                        <p className="text-xs font-bold text-white truncate max-w-xs">{uploadedFile.name}</p>
                        <p className="text-[11px] text-indigo-400 font-medium">Ready for AI optical parsing ({(uploadedFile.size / 1024).toFixed(1)} KB)</p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setUploadedFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="ml-4 p-1 hover:bg-slate-800 rounded-full text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <Upload className="w-8 h-8 text-indigo-400 mb-2" />
                      <p className="text-xs font-semibold text-slate-200 mb-0.5">Upload statement document, spreadsheet, or image</p>
                      <p className="text-[11px] text-slate-500">Supports PDF, JPEG/JPG, PNG, WEBP, Excel, CSV, or Text (.txt)</p>
                    </>
                  )}
                </label>
              </div>

              <div className="flex flex-col justify-center gap-2 border-t md:border-t-0 md:border-l border-slate-800 pt-4 md:pt-0 md:pl-6">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Or Quick Action</span>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-indigo-300 bg-indigo-950/60 hover:bg-indigo-900/80 border border-indigo-800/60 rounded-xl transition-colors cursor-pointer w-full"
                >
                  <Sparkles className="w-4 h-4 text-indigo-400" />
                  Load Sample Data
                </button>
                {(statementText || uploadedFile) && (
                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer w-full"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="statement-input" className="block text-xs font-bold uppercase tracking-wider text-slate-400">
                  Or Paste Raw Statement Text (Any Length)
                </label>
              </div>
              <textarea
                id="statement-input"
                rows={5}
                value={statementText}
                disabled={Boolean(uploadedFile)}
                onChange={(e) => {
                  setStatementText(e.target.value);
                  if (e.target.value) setUploadedFile(null);
                }}
                placeholder={uploadedFile ? "File attached. Clear uploaded file to paste raw text." : "Paste bank statement text here... large statements are automatically split into cycles."}
                className="w-full rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm font-mono text-slate-200 placeholder:text-slate-600 focus:bg-slate-950 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all resize-y disabled:opacity-50"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Info className="w-4 h-4 text-slate-500 shrink-0" />
                <span>Multi-pass cycle processing ensures zero truncation on massive ledgers.</span>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleAnalyse}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 active:scale-[0.99] rounded-xl shadow-lg shadow-indigo-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Processing Cycles...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Generate Finance Dashboard</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Section for Monitored Goals */}
        <div className="bg-slate-900 rounded-2xl border border-slate-800 shadow-xl mb-8 overflow-hidden">
          <button
            type="button"
            onClick={() => setIsCollapsibleOpen(!isCollapsibleOpen)}
            className="w-full px-6 py-4 flex items-center justify-between bg-slate-900 hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                <BookmarkCheck className="w-4 h-4" />
              </div>
              <div className="text-left">
                <h3 className="text-sm font-bold text-white">Monitored Savings Goals & Reduction Plan</h3>
                <p className="text-xs text-slate-400">Total Monitored Savings Target: <strong className="text-emerald-400">${runningTotalMonitoredSavings.toFixed(2)}/mo</strong> ({monitoredGoals.length} goals stored)</p>
              </div>
            </div>
            {isCollapsibleOpen ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
          </button>

          <AnimatePresence>
            {isCollapsibleOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="px-6 pb-6 pt-2 border-t border-slate-800"
              >
                {monitoredGoals.length === 0 ? (
                  <div className="text-center py-8 text-slate-500 text-xs">
                    No savings goals currently monitored. Generate an AI Spending Reduction Plan and click "Monitor" on recommendations to track them here.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-400 pb-2 border-b border-slate-800">
                      <span>Category & Actionable Strategy</span>
                      <span>Target Savings / Running Total</span>
                    </div>
                    {monitoredGoals.map((goal) => (
                      <div key={goal.id} className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 flex items-center justify-between gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[11px] font-bold px-2 py-0.5 bg-indigo-500/20 text-indigo-300 rounded">
                              {goal.category}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">Added: {new Date(goal.timestamp).toLocaleDateString()}</span>
                          </div>
                          <p className="text-xs text-slate-300">{goal.actionableAdvice}</p>
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-right font-mono">
                            <div className="text-xs font-bold text-emerald-400">+${(goal.estimatedSavings || 0).toFixed(2)}/mo</div>
                            <div className="text-[10px] text-slate-500">Running Total: ${runningTotalMonitoredSavings.toFixed(2)}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveMonitoredGoal(goal.id)}
                            className="p-1.5 hover:bg-rose-950/50 text-slate-400 hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
                            title="Remove goal"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Error Message */}
        {error && (
          <motion.div 
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8 p-4 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 flex items-start gap-3 shadow-lg"
          >
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 text-sm">
              <span className="font-semibold block mb-0.5">Notice</span>
              {error}
            </div>
          </motion.div>
        )}

        {/* Loading State Banner with Cycle Progress Bar */}
        <AnimatePresence>
          {loading && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="bg-slate-900/90 backdrop-blur-xl rounded-2xl border border-indigo-900/50 p-12 text-center shadow-2xl mb-8"
            >
              <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center mx-auto mb-4 animate-bounce border border-indigo-500/20">
                <Sparkles className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-white mb-2">Cyclical Multi-Pass Processing</h3>
              <p className="text-sm font-medium text-indigo-400 h-6 transition-all mb-6">
                {loadingMessage}
              </p>
              <div className="max-w-md mx-auto w-full bg-slate-800 rounded-full h-3 overflow-hidden p-0.5 border border-slate-700">
                <div 
                  className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(loadingProgress, 5)}%` }}
                ></div>
              </div>
              <div className="text-xs font-mono text-slate-400 mt-2">{loadingProgress}% Complete</div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Finance Dashboard Results Area */}
        {result && !loading && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="space-y-8"
          >
            {/* 1. KPI Dashboard Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-md">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider">Total Spent</span>
                  <div className="w-7 h-7 rounded-md bg-rose-500/10 text-rose-400 flex items-center justify-center">
                    <TrendingDown className="w-3.5 h-3.5" />
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight">
                  ${(result?.overview?.totalSpent ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Outflows recorded</div>
              </div>

              <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-md">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider">Total Income</span>
                  <div className="w-7 h-7 rounded-md bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                    <TrendingUp className="w-3.5 h-3.5" />
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight">
                  ${(result?.overview?.totalIncome ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Inflows recorded</div>
              </div>

              <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-md">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider">Net Cash Flow</span>
                  <div className={`w-7 h-7 rounded-md flex items-center justify-center ${(result?.overview?.netFlow ?? 0) >= 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>
                    <DollarSign className="w-3.5 h-3.5" />
                  </div>
                </div>
                <div className={`text-xl sm:text-2xl font-bold font-mono tracking-tight ${(result?.overview?.netFlow ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {(result?.overview?.netFlow ?? 0) >= 0 ? '+' : ''}${(result?.overview?.netFlow ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Net period balance</div>
              </div>

              <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-md">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider">Flagged Risk</span>
                  <div className="w-7 h-7 rounded-md bg-amber-500/10 text-amber-400 flex items-center justify-center">
                    <ShieldAlert className="w-3.5 h-3.5" />
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-amber-400 tracking-tight">
                  {result?.overview?.flaggedCount ?? 0} <span className="text-[11px] font-normal text-slate-500">({result?.overview?.uncertainCount ?? 0} uncertain)</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">&gt;80% risk confidence</div>
              </div>
            </div>

            {/* AI Spending Reduction Advice Banner & Button */}
            <div className="bg-gradient-to-r from-indigo-950 via-purple-950 to-slate-900 p-6 sm:p-8 rounded-2xl border border-indigo-800/60 shadow-xl flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0 border border-indigo-500/30">
                  <Lightbulb className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white mb-1">Want to know how to reduce your discretionary spends?</h3>
                  <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
                    Our AI financial advisor analyzes your extracted statement outflows to identify subscriptions, luxury purchases, and avoidable expenses with tailored reduction strategies.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={suggestionsLoading}
                onClick={handleFetchSuggestions}
                className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-xs sm:text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 active:scale-[0.99] rounded-xl shadow-lg shadow-indigo-600/30 transition-all shrink-0 cursor-pointer disabled:opacity-50"
              >
                {suggestionsLoading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Analyzing Spends...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Get Spending Reduction Plan</span>
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </>
                )}
              </button>
            </div>

            {/* 2. All Graphs Below KPI Dashboard (Separate Full-Width Line Items) */}
            <div className="space-y-8">
              {/* Spend Categories Pie / Donut Chart */}
              <div className="bg-slate-900 rounded-2xl border border-slate-800 shadow-lg p-6 sm:p-8 flex flex-col justify-between">
                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <PieChartIcon className="w-4 h-4 text-indigo-400" />
                      Spend Categories (Pie Chart)
                    </h3>
                    <p className="text-xs text-slate-400">Proportional distribution of extracted outflows.</p>
                  </div>
                  <span className="text-xs font-semibold px-3 py-1 bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 rounded-full">
                    {spendingSummaryData.length} Categories
                  </span>
                </div>

                <div className="my-auto">
                  {renderDonutChart()}
                </div>
              </div>

              {/* Daily Spends Line Graph */}
              <div className="bg-slate-900 rounded-2xl border border-slate-800 shadow-lg p-6 sm:p-8 flex flex-col justify-between">
                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <LineChartIcon className="w-4 h-4 text-indigo-400" />
                      Daily Spends (Line Graph)
                    </h3>
                    <p className="text-xs text-slate-400">Chronological daily outflow totals extracted from ledger.</p>
                  </div>
                  <span className="text-xs font-semibold px-3 py-1 bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 rounded-full">
                    Daily Timeline
                  </span>
                </div>

                <div className="my-auto">
                  {renderDailyLineGraph()}
                </div>
              </div>
            </div>

            {/* Export Actions Bar */}
            <div className="flex items-center justify-between bg-slate-900 p-4 rounded-2xl border border-slate-800 shadow-lg">
              <div>
                <h3 className="text-sm font-bold text-white">Extracted Transaction Ledger</h3>
                <p className="text-xs text-slate-400">Account holder headers ignored. Reviewing extracted transaction rows and risk flags.</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-300 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-300 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                >
                  {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                  {copiedJson ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>
            </div>

            {/* Flagged & Analyzed Transactions Table */}
            <div className="bg-slate-900 rounded-2xl border border-slate-800 shadow-lg overflow-hidden">
              <div className="p-6 border-b border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-white">Extracted Transactions & Risk Audit</h3>
                  <p className="text-xs text-slate-400">Full ledger parsed cleanly with risk analyst justifications.</p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search transactions..."
                      className="w-full pl-10 pr-4 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl focus:bg-slate-950 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-slate-200 outline-none transition-all"
                    />
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto">
                    {['all', 'yes', 'uncertain', 'no'].map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFilterFlag(f)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer shrink-0 ${filterFlag === f ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
                      >
                        {f === 'yes' ? 'Flagged' : f === 'uncertain' ? 'Uncertain' : f === 'no' ? 'Clean' : 'All'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
                      <th className="py-3 px-4 sm:px-6">Date</th>
                      <th className="py-3 px-4 sm:px-6">Description</th>
                      <th className="py-3 px-4 sm:px-6 text-right">Amount</th>
                      <th className="py-3 px-4 sm:px-6">Category</th>
                      <th className="py-3 px-4 sm:px-6">Flag</th>
                      <th className="py-3 px-4 sm:px-6">Analyst Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-xs text-slate-300">
                    {filteredTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-slate-500">
                          No transactions found matching your criteria.
                        </td>
                      </tr>
                    ) : (
                      filteredTransactions.map((tx, idx) => {
                        const isFlagged = (tx.flag || '').toLowerCase() === 'yes';
                        const isUncertain = (tx.flag || '').toLowerCase() === 'uncertain';
                        return (
                          <tr key={idx} className="hover:bg-slate-800/40 transition-colors">
                            <td className="py-4 px-4 sm:px-6 font-mono whitespace-nowrap text-slate-400">{tx.date || ''}</td>
                            <td className="py-4 px-4 sm:px-6 font-medium text-white">{tx.description || ''}</td>
                            <td className={`py-4 px-4 sm:px-6 text-right font-mono font-semibold ${(tx.amount || 0) >= 0 ? 'text-emerald-400' : 'text-slate-200'}`}>
                              {(tx.amount || 0) >= 0 ? '+' : ''}${Math.abs(tx.amount || 0).toFixed(2)}
                            </td>
                            <td className="py-4 px-4 sm:px-6 whitespace-nowrap">
                              <span className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-800 text-slate-300">
                                {tx.category || 'General'}
                              </span>
                            </td>
                            <td className="py-4 px-4 sm:px-6 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                                isFlagged 
                                  ? 'bg-rose-950/80 text-rose-300 border border-rose-800' 
                                  : isUncertain 
                                  ? 'bg-amber-950/80 text-amber-300 border border-amber-800'
                                  : 'bg-emerald-950/80 text-emerald-300 border border-emerald-800'
                              }`}>
                                {isFlagged && <AlertTriangle className="w-3 h-3 text-rose-400" />}
                                {isUncertain && <HelpCircle className="w-3 h-3 text-amber-400" />}
                                {!isFlagged && !isUncertain && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                                <span className="capitalize">{tx.flag || 'no'}</span>
                              </span>
                            </td>
                            <td className="py-4 px-4 sm:px-6 text-slate-400 max-w-xs leading-relaxed">{tx.reason || ''}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* Empty Result Retry Modal */}
        <AnimatePresence>
          {showRetryModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl relative text-center"
              >
                <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto mb-4">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-white mb-2">No Transactions Detected</h3>
                <p className="text-xs sm:text-sm text-slate-300 mb-6 leading-relaxed">
                  We noticed the extracted sections came out blank. Would you like to retry the process or double-check the information provided?
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowRetryModal(false)}
                    className="flex-1 px-4 py-2.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                  >
                    Review Input
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowRetryModal(false);
                      handleAnalyse();
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Retry Process
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Spend Reduction / Suggestions Modal */}
        <AnimatePresence>
          {showSuggestionsModal && suggestionsResult && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-6">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                      <Lightbulb className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-white">AI Spending Reduction Plan</h3>
                      <p className="text-xs text-slate-400">Select recommendations to monitor and track potential savings</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSuggestionsModal(false)}
                    className="p-2 hover:bg-slate-800 rounded-full text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="bg-gradient-to-r from-emerald-950 to-slate-900 p-5 rounded-2xl border border-emerald-800/60 mb-6 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider block mb-1">Potential Monthly Savings</span>
                    <span className="text-2xl sm:text-3xl font-extrabold font-mono text-white">
                      ${(suggestionsResult?.potentialMonthlySavings ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                    <CheckCircle className="w-6 h-6" />
                  </div>
                </div>

                <div className="space-y-4 mb-6">
                  {(suggestionsResult?.suggestions || []).map((sug, idx) => {
                    const isChecked = Boolean(selectedSuggestionIds[sug.id!]);
                    return (
                      <div key={idx} className={`p-4 rounded-xl border transition-all ${isChecked ? 'bg-indigo-950/40 border-indigo-500/60' : 'bg-slate-950/80 border-slate-800'}`}>
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleCheckbox(sug.id!)}
                            className="mt-1 w-4 h-4 rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                          <div className="flex-1">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-bold px-2.5 py-0.5 bg-indigo-500/20 text-indigo-300 rounded-md">
                                {sug.category || 'Category'}
                              </span>
                              <div className="text-right font-mono">
                                <span className="text-xs text-slate-400">Current: ${(sug.currentSpend || 0).toFixed(2)} | </span>
                                <span className="text-xs text-emerald-400 font-bold">Save ~${(sug.estimatedSavings || 0).toFixed(2)}/mo</span>
                              </div>
                            </div>
                            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mb-2">
                              {sug.actionableAdvice || ''}
                            </p>
                            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-800/60">
                              <span>Difficulty: <strong className={sug.difficulty === 'Easy' ? 'text-emerald-400' : sug.difficulty === 'Medium' ? 'text-amber-400' : 'text-rose-400'}>{sug.difficulty || 'Easy'}</strong></span>
                              {isChecked && <span className="text-indigo-400 font-semibold flex items-center gap-1"><Check className="w-3 h-3" /> Marked for monitoring</span>}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400 flex items-center gap-1"><Share2 className="w-3.5 h-3.5" /> Share:</span>
                    <button
                      type="button"
                      onClick={handleShareWhatsApp}
                      className="px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/80 border border-emerald-800 rounded-lg transition-colors cursor-pointer"
                    >
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={handleShareGmail}
                      className="px-3 py-1.5 text-xs font-semibold text-rose-300 bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800 rounded-lg transition-colors cursor-pointer"
                    >
                      Gmail
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyShare}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                    >
                      {copiedShare ? 'Copied!' : 'Copy'}
                    </button>
                  </div>

                  <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      onClick={() => setShowSuggestionsModal(false)}
                      className="px-4 py-2.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                    >
                      Close
                    </button>
                    {Object.values(selectedSuggestionIds).some(Boolean) && (
                      <button
                        type="button"
                        onClick={handleMonitorSelected}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl shadow-lg transition-all cursor-pointer animate-pulse"
                      >
                        <Target className="w-4 h-4" />
                        Monitor Selected ({Object.values(selectedSuggestionIds).filter(Boolean).length})
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Spend Reduction Loading Modal with Witty Messages */}
        <AnimatePresence>
          {suggestionsLoading && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-8 shadow-2xl text-center"
              >
                <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center mx-auto mb-4 animate-bounce border border-indigo-500/20">
                  <Sparkles className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-white mb-2">Generating Spending Reduction Plan</h3>
                <p className="text-xs font-medium text-indigo-400 h-10 transition-all mb-6">
                  {WITTY_MESSAGES[wittyIndex]}
                </p>
                <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden p-0.5 border border-slate-700 mb-2">
                  <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full animate-[shimmer_1.5s_infinite]" style={{ width: '75%' }}></div>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">Analyzing discretionary outflows</span>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </main>

      {/* Bottom Footer Link for Performance Evaluation Dashboard (Visible to All Users) */}
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-6 border-t border-slate-800/80 mt-12 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
        <span>Statement Summariser • Financial Analytics &amp; Risk Audit</span>
        <a
          href="#/performance-evaluation"
          onClick={(e) => {
            e.preventDefault();
            navigateToPage('performance-evaluation');
          }}
          className="inline-flex items-center gap-1.5 text-indigo-400 hover:text-indigo-300 font-semibold underline underline-offset-4 transition-colors"
        >
          <Activity className="w-3.5 h-3.5" />
          Performance Evaluation
        </a>
      </footer>
    </div>
  );
}
