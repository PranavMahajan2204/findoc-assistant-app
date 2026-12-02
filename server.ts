import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import * as XLSX from 'xlsx';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function repairJson(jsonStr: string): any {
  try {
    return JSON.parse(jsonStr);
  } catch (e) {
    let fixed = jsonStr.trim();
    fixed = fixed.replace(/^```json/, '').replace(/^```/, '').replace(/```$/, '').trim();
    try {
      return JSON.parse(fixed);
    } catch (e2) {
      fixed = fixed.replace(/,\s*([\]}])/, '$1');
      fixed = fixed.replace(/,\s*"[^"]*"\s*:\s*$/, '');
      
      const openBraces = (fixed.match(/{/g) || []).length - (fixed.match(/}/g) || []).length;
      const openBrackets = (fixed.match(/\[/g) || []).length - (fixed.match(/\]/g) || []).length;
      const quoteCount = (fixed.match(/(^|[^\\])"/g) || []).length;
      
      if (quoteCount % 2 === 1) {
        fixed += '"';
      }
      for (let i = 0; i < openBrackets; i++) fixed += ']';
      for (let i = 0; i < openBraces; i++) fixed += '}';
      
      try {
        return JSON.parse(fixed);
      } catch (e3) {
        const match = fixed.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            return JSON.parse(match[0]);
          } catch (e4) {}
        }
        throw e;
      }
    }
  }
}

function chunkTextByLines(text: string, linesPerChunk: number = 40): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  for (let i = 0; i < lines.length; i += linesPerChunk) {
    chunks.push(lines.slice(i, i + linesPerChunk).join('\n'));
  }
  return chunks.length > 0 ? chunks : [text];
}

export interface EvalMetrics {
  id: string;
  timestamp: string;
  statementName: string;
  statementType: string;
  precision: number;
  recall: number;
  f1: number;
  totalExtracted: number;
  sourceCandidateCount: number;
  verifiedCount: number;
  uncertainCount: number;
  flaggedCount: number;
  cyclesCount: number;
  processingTimeMs: number;
}

function computeEvaluationMetrics(params: {
  rawTextContent: string;
  isFilePdfOrImage: boolean;
  transactions: any[];
  documentAudit?: { totalLedgerRowsVisible?: number };
  cyclesCount: number;
  processingTimeMs: number;
  statementName: string;
  statementType: string;
}): EvalMetrics {
  const {
    rawTextContent,
    isFilePdfOrImage,
    transactions,
    documentAudit,
    cyclesCount,
    processingTimeMs,
    statementName,
    statementType,
  } = params;

  const txs = Array.isArray(transactions) ? transactions : [];
  const genericCategories = new Set(['miscellaneous', 'general', 'unknown', 'other', 'uncategorized', '']);

  let sourceCandidateCount = 0;
  let matchedSourceCount = 0;
  let verifiedCount = 0;
  let uncertainCount = 0;
  let flaggedCount = 0;
  let precisionScoreSum = 0;

  if (!isFilePdfOrImage && rawTextContent) {
    const headerOrSummaryPattern = /^\s*(account\s+holder|account\s+number|statement\s+period|branch|opening\s+balance|closing\s+balance|beginning\s+balance|ending\s+balance|total\s+debits|total\s+credits|page\s+\d+|iban|swift|date\s*[|,]\s*description)/i;
    const monetaryPattern = /[+-]?\$?\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})|[+-]\s*\d+(?:\.\d+)?/g;

    const lines = rawTextContent.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const candidateLineAmounts: number[][] = [];
    const allSourceNumbers: number[] = [];

    for (const line of lines) {
      if (headerOrSummaryPattern.test(line)) continue;
      const matches = line.match(monetaryPattern);
      if (matches && matches.length > 0) {
        const parsedNums = matches
          .map(m => Math.abs(parseFloat(m.replace(/[$,\s]/g, ''))))
          .filter(n => !isNaN(n) && n > 0);
        if (parsedNums.length > 0) {
          candidateLineAmounts.push(parsedNums);
          allSourceNumbers.push(...parsedNums);
        }
      }
    }

    sourceCandidateCount = candidateLineAmounts.length;
    const consumedLines = new Set<number>();

    for (const tx of txs) {
      const txAmt = Math.abs(Number(tx.amount) || 0);
      const hasValidFields = Boolean(
        String(tx.date || '').trim() &&
        String(tx.description || '').trim() &&
        typeof tx.amount === 'number' &&
        !isNaN(tx.amount)
      );
      const flagLower = String(tx.flag || '').trim().toLowerCase();
      if (flagLower === 'yes') flaggedCount++;
      if (flagLower === 'uncertain') uncertainCount++;

      const riskDecisive = flagLower === 'yes' || flagLower === 'no';
      const catLower = String(tx.category || '').trim().toLowerCase();
      const categoryDecisive = !genericCategories.has(catLower);

      let matchedLine = false;
      if (txAmt > 0) {
        for (let idx = 0; idx < candidateLineAmounts.length; idx++) {
          if (consumedLines.has(idx)) continue;
          if (candidateLineAmounts[idx].some(n => Math.abs(n - txAmt) <= 0.02)) {
            consumedLines.add(idx);
            matchedSourceCount++;
            matchedLine = true;
            break;
          }
        }
      }

      const amountVerified =
        matchedLine ||
        (txAmt > 0 && allSourceNumbers.some(n => Math.abs(n - txAmt) <= 0.02));

      if (!amountVerified || !hasValidFields) {
        precisionScoreSum += 0;
      } else if (riskDecisive && categoryDecisive) {
        precisionScoreSum += 1.0;
        verifiedCount++;
      } else if (riskDecisive || categoryDecisive) {
        precisionScoreSum += 0.75;
        verifiedCount++;
      } else {
        precisionScoreSum += 0.5;
      }
    }

    const expectedCount = Math.max(sourceCandidateCount, matchedSourceCount);
    const recall = expectedCount > 0 ? Math.min(1, matchedSourceCount / expectedCount) : (txs.length > 0 ? 1 : 0);
    const precision = txs.length > 0 ? Math.min(1, precisionScoreSum / txs.length) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    return {
      id: `eval_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      statementName: statementName.slice(0, 250),
      statementType: statementType.slice(0, 60),
      precision: Number(precision.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1: Number(f1.toFixed(4)),
      totalExtracted: txs.length,
      sourceCandidateCount: expectedCount,
      verifiedCount,
      uncertainCount,
      flaggedCount,
      cyclesCount: Math.max(1, cyclesCount),
      processingTimeMs: Math.max(0, Math.round(processingTimeMs)),
    };
  } else {
    // PDF / Image path
    const auditedTotal = Number(documentAudit?.totalLedgerRowsVisible) || 0;
    sourceCandidateCount = Math.max(txs.length, auditedTotal);

    for (const tx of txs) {
      const hasValidFields = Boolean(
        String(tx.date || '').trim() &&
        String(tx.description || '').trim() &&
        typeof tx.amount === 'number' &&
        !isNaN(tx.amount) &&
        tx.amount !== 0
      );
      const flagLower = String(tx.flag || '').trim().toLowerCase();
      if (flagLower === 'yes') flaggedCount++;
      if (flagLower === 'uncertain') uncertainCount++;

      const riskDecisive = flagLower === 'yes' || flagLower === 'no';
      const catLower = String(tx.category || '').trim().toLowerCase();
      const categoryDecisive = !genericCategories.has(catLower);

      if (!hasValidFields) {
        precisionScoreSum += 0;
      } else if (riskDecisive && categoryDecisive) {
        precisionScoreSum += 1.0;
        verifiedCount++;
      } else if (riskDecisive || categoryDecisive) {
        precisionScoreSum += 0.75;
        verifiedCount++;
      } else {
        precisionScoreSum += 0.5;
      }
    }

    const recall = sourceCandidateCount > 0 ? Math.min(1, txs.length / sourceCandidateCount) : 0;
    const precision = txs.length > 0 ? Math.min(1, precisionScoreSum / txs.length) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    return {
      id: `eval_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      statementName: statementName.slice(0, 250),
      statementType: statementType.slice(0, 60),
      precision: Number(precision.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1: Number(f1.toFixed(4)),
      totalExtracted: txs.length,
      sourceCandidateCount,
      verifiedCount,
      uncertainCount,
      flaggedCount,
      cyclesCount: Math.max(1, cyclesCount),
      processingTimeMs: Math.max(0, Math.round(processingTimeMs)),
    };
  }
}

function normalizeMimeType(mime: string, fileName?: string): string {
  const m = (mime || '').toLowerCase().trim();
  const f = (fileName || '').toLowerCase().trim();
  if (m === 'application/pdf' || f.endsWith('.pdf')) return 'application/pdf';
  if (m.includes('png') || f.endsWith('.png')) return 'image/png';
  if (m.includes('webp') || f.endsWith('.webp')) return 'image/webp';
  if (m.includes('gif') || f.endsWith('.gif')) return 'image/gif';
  if (m.includes('jpg') || m.includes('jpeg') || f.endsWith('.jpg') || f.endsWith('.jpeg')) return 'image/jpeg';
  if (m.startsWith('image/')) return 'image/jpeg';
  return mime || 'application/octet-stream';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const MODEL_NAME = 'gemini-3.1-flash-lite';

  const systemInstruction = `You are an expert financial ledger extraction and risk analysis AI. 
Regardless of document format, lack of column headers, unstructured layout, or presence of account holder details, bank headers, addresses, or disclaimers, your task is to intelligently scan the text or file chunk and extract EVERY single financial transaction entry. 
Read the description and comments associated with each transaction to smartly determine its nature, date, amount, and appropriate category (e.g., Groceries, Dining, Subscriptions, Income, Utilities, Transport, Shopping, Investments, Transfers, Bank Fees, Miscellaneous). 

Return a valid JSON object containing:
1. "transactions": An array of objects with keys: date (string), description (string), amount (number), category (string), flag ("yes" | "no" | "uncertain"), reason (string). Flag a transaction only if you are more than 80% sure it's suspicious/risk-prone. Otherwise write 'uncertain' or 'no'.
2. "spendingSummary": An array of objects with keys: category (string), totalAmount (number), percentage (number), description (string).
3. "dailySpends": An array of objects with keys: date (string), amount (number) representing total outflows/spend for each date.
4. "overview": An object with totalSpent (number), totalIncome (number), netFlow (number), flaggedCount (number), uncertainCount (number), riskAssessment (string).
5. "documentAudit": An object with totalLedgerRowsVisible (number representing total distinct transaction rows observed in the source document).`;

  // Standard analyze endpoint
  app.post('/api/analyze', async (req, res) => {
    const startTime = Date.now();
    try {
      const { statementText, fileData, mimeType, statementName } = req.body;
      
      let rawTextContent = '';
      let isFilePdfOrImage = false;
      let resolvedName = statementName || 'Pasted Statement';
      let resolvedType = 'Raw Text';

      if (fileData && mimeType) {
        const buffer = Buffer.from(fileData, 'base64');
        if (mimeType === 'application/pdf' || mimeType.startsWith('image/')) {
          isFilePdfOrImage = true;
          resolvedType = mimeType === 'application/pdf' ? 'PDF Document' : 'Image Document';
          if (!statementName) resolvedName = mimeType === 'application/pdf' ? 'Uploaded PDF Statement' : 'Uploaded Image Statement';
        } else if (
          mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
          mimeType === 'application/vnd.ms-excel' ||
          mimeType === 'text/csv' ||
          mimeType === 'application/csv'
        ) {
          resolvedType = mimeType.includes('csv') ? 'CSV Ledger' : 'Excel Workbook';
          if (!statementName) resolvedName = 'Uploaded Spreadsheet';
          if (mimeType === 'text/csv' || mimeType === 'application/csv') {
            rawTextContent = buffer.toString('utf-8');
          } else {
            try {
              const workbook = XLSX.read(buffer, { type: 'buffer' });
              const sheetName = workbook.SheetNames[0];
              const worksheet = workbook.Sheets[sheetName];
              rawTextContent = XLSX.utils.sheet_to_csv(worksheet);
            } catch (xlsxErr) {
              rawTextContent = buffer.toString('utf-8');
            }
          }
        } else {
          resolvedType = 'Text File';
          if (!statementName) resolvedName = 'Uploaded Text Statement';
          rawTextContent = buffer.toString('utf-8');
        }
      } else {
        if (!statementText || typeof statementText !== 'string' || !statementText.trim()) {
          return res.status(400).json({ error: 'Please provide bank statement text or upload a file.' });
        }
        rawTextContent = statementText;
      }

      if (isFilePdfOrImage) {
        const cleanMime = normalizeMimeType(mimeType, resolvedName);
        const response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            { inlineData: { mimeType: cleanMime, data: fileData } },
            { text: "Smartly extract all transactional ledger entries from this document and return structured JSON." }
          ],
          config: {
            systemInstruction,
            maxOutputTokens: 32768,
            responseMimeType: 'application/json',
          }
        });
        const cleanText = (response.text || '{}').trim();
        const parsed = repairJson(cleanText);
        const txs = parsed.transactions || [];
        let totalSpent = 0;
        let totalIncome = 0;
        let flaggedCount = 0;
        let uncertainCount = 0;
        txs.forEach((t: any) => {
          if ((t.amount || 0) < 0) totalSpent += Math.abs(t.amount);
          else totalIncome += (t.amount || 0);
          if (t.flag?.toLowerCase() === 'yes') flaggedCount++;
          else if (t.flag?.toLowerCase() === 'uncertain') uncertainCount++;
        });
        const overview = parsed.overview || {
          totalSpent,
          totalIncome,
          netFlow: totalIncome - totalSpent,
          flaggedCount,
          uncertainCount,
          riskAssessment: flaggedCount > 2 ? 'Elevated Risk Profile' : 'Normal Risk Profile'
        };
        const evalMetrics = computeEvaluationMetrics({
          rawTextContent: '',
          isFilePdfOrImage: true,
          transactions: txs,
          documentAudit: parsed.documentAudit,
          cyclesCount: 1,
          processingTimeMs: Date.now() - startTime,
          statementName: resolvedName,
          statementType: resolvedType,
        });
        return res.json({ ...parsed, overview, transactions: txs, evalMetrics });
      }

      const chunks = chunkTextByLines(rawTextContent, 45);
      const allTransactions: any[] = [];
      const allDailySpends: any[] = [];
      const categoryMap: { [cat: string]: number } = {};

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `Here is part ${i + 1} of ${chunks.length} of the bank statement:\n\n${chunk}`,
          config: {
            systemInstruction,
            maxOutputTokens: 16384,
            responseMimeType: 'application/json',
          }
        });

        const cleanText = (response.text || '{}').trim();
        const partialData = repairJson(cleanText);

        if (partialData.transactions) {
          allTransactions.push(...partialData.transactions);
        }
        if (partialData.spendingSummary) {
          partialData.spendingSummary.forEach((s: any) => {
            categoryMap[s.category] = (categoryMap[s.category] || 0) + (s.totalAmount || 0);
          });
        }
        if (partialData.dailySpends) {
          allDailySpends.push(...partialData.dailySpends);
        }
      }

      let totalSpent = 0;
      let totalIncome = 0;
      let flaggedCount = 0;
      let uncertainCount = 0;

      allTransactions.forEach(t => {
        if ((t.amount || 0) < 0) totalSpent += Math.abs(t.amount);
        else totalIncome += (t.amount || 0);
        if (t.flag?.toLowerCase() === 'yes') flaggedCount++;
        else if (t.flag?.toLowerCase() === 'uncertain') uncertainCount++;
      });

      const spendingSummary = Object.entries(categoryMap).map(([category, totalAmount]) => ({
        category,
        totalAmount,
        percentage: totalSpent > 0 ? (totalAmount / totalSpent) * 100 : 0,
        description: 'Outflow category'
      }));

      const dailyMap: { [date: string]: number } = {};
      allDailySpends.forEach(d => {
        dailyMap[d.date || 'Unknown'] = (dailyMap[d.date || 'Unknown'] || 0) + (d.amount || 0);
      });
      const dailySpends = Object.entries(dailyMap).map(([date, amount]) => ({ date, amount }));

      const evalMetrics = computeEvaluationMetrics({
        rawTextContent,
        isFilePdfOrImage: false,
        transactions: allTransactions,
        cyclesCount: chunks.length,
        processingTimeMs: Date.now() - startTime,
        statementName: resolvedName,
        statementType: resolvedType,
      });

      const finalResult = {
        overview: {
          totalSpent,
          totalIncome,
          netFlow: totalIncome - totalSpent,
          flaggedCount,
          uncertainCount,
          riskAssessment: flaggedCount > 2 ? 'Elevated Risk Profile' : 'Normal Risk Profile'
        },
        spendingSummary,
        dailySpends,
        transactions: allTransactions,
        evalMetrics,
      };

      res.json(finalResult);
    } catch (err: any) {
      console.error('Analysis error details:', err);
      res.status(500).json({ error: err.message || 'Failed to analyze statement.' });
    }
  });

  // SSE Stream endpoint for multi-pass cyclical processing progress
  app.post('/api/analyze-stream', async (req, res) => {
    const startTime = Date.now();
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch (e) {
        clearInterval(heartbeat);
      }
    }, 3000);

    req.on('close', () => {
      clearInterval(heartbeat);
    });

    try {
      const { statementText, fileData, mimeType, statementName } = req.body;
      
      let rawTextContent = '';
      let isFilePdfOrImage = false;
      let resolvedName = statementName || 'Pasted Statement';
      let resolvedType = 'Raw Text';

      if (fileData && mimeType) {
        const buffer = Buffer.from(fileData, 'base64');
        if (mimeType === 'application/pdf' || mimeType.startsWith('image/')) {
          isFilePdfOrImage = true;
          resolvedType = mimeType === 'application/pdf' ? 'PDF Document' : 'Image Document';
          if (!statementName) resolvedName = mimeType === 'application/pdf' ? 'Uploaded PDF Statement' : 'Uploaded Image Statement';
        } else if (
          mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
          mimeType === 'application/vnd.ms-excel' ||
          mimeType === 'text/csv' ||
          mimeType === 'application/csv'
        ) {
          resolvedType = mimeType.includes('csv') ? 'CSV Ledger' : 'Excel Workbook';
          if (!statementName) resolvedName = 'Uploaded Spreadsheet';
          if (mimeType === 'text/csv' || mimeType === 'application/csv') {
            rawTextContent = buffer.toString('utf-8');
          } else {
            try {
              const workbook = XLSX.read(buffer, { type: 'buffer' });
              const sheetName = workbook.SheetNames[0];
              const worksheet = workbook.Sheets[sheetName];
              rawTextContent = XLSX.utils.sheet_to_csv(worksheet);
            } catch (xlsxErr) {
              rawTextContent = buffer.toString('utf-8');
            }
          }
        } else {
          resolvedType = 'Text File';
          if (!statementName) resolvedName = 'Uploaded Text Statement';
          rawTextContent = buffer.toString('utf-8');
        }
      } else {
        if (!statementText || typeof statementText !== 'string' || !statementText.trim()) {
          res.write(`data: ${JSON.stringify({ error: 'Please provide statement text or file.' })}\n\n`);
          return;
        }
        rawTextContent = statementText;
      }

      if (isFilePdfOrImage) {
        const cleanMime = normalizeMimeType(mimeType, resolvedName);
        res.write(`data: ${JSON.stringify({ type: 'progress', cycle: 1, total: 1, message: 'Processing document...' })}\n\n`);
        const response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            { inlineData: { mimeType: cleanMime, data: fileData } },
            { text: "Smartly extract all transactional ledger entries from this document and return structured JSON." }
          ],
          config: {
            systemInstruction,
            maxOutputTokens: 32768,
            responseMimeType: 'application/json',
          }
        });
        const cleanText = (response.text || '{}').trim();
        const parsed = repairJson(cleanText);
        const txs = parsed.transactions || [];
        let totalSpent = 0;
        let totalIncome = 0;
        let flaggedCount = 0;
        let uncertainCount = 0;
        txs.forEach((t: any) => {
          if ((t.amount || 0) < 0) totalSpent += Math.abs(t.amount);
          else totalIncome += (t.amount || 0);
          if (t.flag?.toLowerCase() === 'yes') flaggedCount++;
          else if (t.flag?.toLowerCase() === 'uncertain') uncertainCount++;
        });
        const overview = parsed.overview || {
          totalSpent,
          totalIncome,
          netFlow: totalIncome - totalSpent,
          flaggedCount,
          uncertainCount,
          riskAssessment: flaggedCount > 2 ? 'Elevated Risk Profile' : 'Normal Risk Profile'
        };
        const evalMetrics = computeEvaluationMetrics({
          rawTextContent: '',
          isFilePdfOrImage: true,
          transactions: txs,
          documentAudit: parsed.documentAudit,
          cyclesCount: 1,
          processingTimeMs: Date.now() - startTime,
          statementName: resolvedName,
          statementType: resolvedType,
        });
        const result = {
          ...parsed,
          overview,
          transactions: txs,
          evalMetrics,
        };
        res.write(`data: ${JSON.stringify({ type: 'complete', result })}\n\n`);
        return;
      }

      const chunks = chunkTextByLines(rawTextContent, 40);
      const totalCycles = chunks.length;
      const allTransactions: any[] = [];
      const allDailySpends: any[] = [];
      const categoryMap: { [cat: string]: number } = {};

      for (let i = 0; i < totalCycles; i++) {
        res.write(`data: ${JSON.stringify({ type: 'progress', cycle: i + 1, total: totalCycles, message: `Processing cycle ${i + 1} of ${totalCycles} (extracting ledger entries)...` })}\n\n`);
        
        const chunk = chunks[i];
        const response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `Here is part ${i + 1} of ${totalCycles} of the bank statement:\n\n${chunk}`,
          config: {
            systemInstruction,
            maxOutputTokens: 16384,
            responseMimeType: 'application/json',
          }
        });

        const cleanText = (response.text || '{}').trim();
        const partialData = repairJson(cleanText);

        if (partialData.transactions) {
          allTransactions.push(...partialData.transactions);
        }
        if (partialData.spendingSummary) {
          partialData.spendingSummary.forEach((s: any) => {
            categoryMap[s.category] = (categoryMap[s.category] || 0) + (s.totalAmount || 0);
          });
        }
        if (partialData.dailySpends) {
          allDailySpends.push(...partialData.dailySpends);
        }
      }

      let totalSpent = 0;
      let totalIncome = 0;
      let flaggedCount = 0;
      let uncertainCount = 0;

      allTransactions.forEach(t => {
        if ((t.amount || 0) < 0) totalSpent += Math.abs(t.amount);
        else totalIncome += (t.amount || 0);
        if (t.flag?.toLowerCase() === 'yes') flaggedCount++;
        else if (t.flag?.toLowerCase() === 'uncertain') uncertainCount++;
      });

      const spendingSummary = Object.entries(categoryMap).map(([category, totalAmount]) => ({
        category,
        totalAmount,
        percentage: totalSpent > 0 ? (totalAmount / totalSpent) * 100 : 0,
        description: 'Outflow category'
      }));

      const dailyMap: { [date: string]: number } = {};
      allDailySpends.forEach(d => {
        dailyMap[d.date || 'Unknown'] = (dailyMap[d.date || 'Unknown'] || 0) + (d.amount || 0);
      });
      const dailySpends = Object.entries(dailyMap).map(([date, amount]) => ({ date, amount }));

      const evalMetrics = computeEvaluationMetrics({
        rawTextContent,
        isFilePdfOrImage: false,
        transactions: allTransactions,
        cyclesCount: totalCycles,
        processingTimeMs: Date.now() - startTime,
        statementName: resolvedName,
        statementType: resolvedType,
      });

      const finalResult = {
        overview: {
          totalSpent,
          totalIncome,
          netFlow: totalIncome - totalSpent,
          flaggedCount,
          uncertainCount,
          riskAssessment: flaggedCount > 2 ? 'Elevated Risk Profile' : 'Normal Risk Profile'
        },
        spendingSummary,
        dailySpends,
        transactions: allTransactions,
        evalMetrics,
      };

      res.write(`data: ${JSON.stringify({ type: 'complete', result: finalResult })}\n\n`);
    } catch (err: any) {
      console.error('Stream analysis error:', err);
      res.write(`data: ${JSON.stringify({ error: err.message || 'Analysis failed' })}\n\n`);
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });

  app.post('/api/suggestions', async (req, res) => {
    try {
      const { analysisResult } = req.body;
      if (!analysisResult) {
        return res.status(400).json({ error: 'Analysis result required.' });
      }

      const prompt = `Based on this bank statement analysis result:
${JSON.stringify(analysisResult, null, 2)}

Act as an expert financial advisor and risk analyst. Provide actionable, specific suggestions on how the user can reduce their discretionary cash outflows and avoid unnecessary spends. Return a valid JSON object with:
1. "potentialMonthlySavings": number (estimated total monthly savings possible)
2. "suggestions": An array of objects with keys:
   - "category": string
   - "currentSpend": number
   - "actionableAdvice": string
   - "difficulty": "Easy" | "Medium" | "Hard"
   - "estimatedSavings": number`;

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          maxOutputTokens: 16384,
          responseMimeType: 'application/json'
        }
      });

      const rawText = response.text;
      if (!rawText) {
        throw new Error('No response generated from Gemini model.');
      }

      const data = repairJson(rawText);
      res.json(data);
    } catch (err: any) {
      console.error('Suggestions error details:', err);
      res.status(500).json({ error: err.message || 'Failed to generate suggestions.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = process.env.PORT || 3000;
  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
