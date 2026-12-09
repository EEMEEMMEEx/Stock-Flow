import { useState, useRef, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sparkles,
  Send,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Bot,
  User,
  Package,
  Building2,
  AlertTriangle
} from 'lucide-react';
import toast from 'react-hot-toast';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/i18n';
import {
  askStockFlowCopilot
} from '@/lib/geminiCopilot';
import { getSafeExternalUrl } from '@/lib/urlSafety';

/**
 * Format markdown text safely into React elements
 */
function FormattedMarkdown({ content }) {
  if (!content) return null;

  // Split lines
  const lines = content.split('\n');

  return (
    <div className="space-y-1.5 text-sm leading-relaxed break-words">
      {lines.map((line, idx) => {
        const trimmed = line.trim();

        // Empty lines
        if (!trimmed) {
          return <div key={idx} className="h-1.5" />;
        }

        // Headings
        if (trimmed.startsWith('### ')) {
          return <h4 key={idx} className="text-sm font-bold text-foreground mt-2">{trimmed.slice(4)}</h4>;
        }
        if (trimmed.startsWith('## ')) {
          return <h3 key={idx} className="text-base font-bold text-primary mt-2">{trimmed.slice(3)}</h3>;
        }
        if (trimmed.startsWith('# ')) {
          return <h2 key={idx} className="text-lg font-bold text-primary mt-2.5">{trimmed.slice(2)}</h2>;
        }

        // Bullet lists
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          const itemText = trimmed.slice(2);
          return (
            <div key={idx} className="flex items-start gap-2 ml-1">
              <span className="text-primary font-bold select-none">•</span>
              <span className="flex-1">{renderInlineStyles(itemText)}</span>
            </div>
          );
        }

        // Numbered list
        const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 ml-1">
              <span className="text-primary font-semibold text-xs min-w-[1.2rem] select-none">{numMatch[1]}.</span>
              <span className="flex-1">{renderInlineStyles(numMatch[2])}</span>
            </div>
          );
        }

        // Table row representation
        if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
          const cells = trimmed.slice(1, -1).split('|').map(c => c.trim());
          const isSeparator = cells.every(c => /^[-:]+$/.test(c));
          if (isSeparator) return null;
          return (
            <div key={idx} className="grid grid-flow-col auto-cols-fr gap-2 py-1 px-2 border-b border-border/40 text-xs font-mono bg-muted/20 rounded">
              {cells.map((cell, cIdx) => (
                <div key={cIdx} className="truncate">{renderInlineStyles(cell)}</div>
              ))}
            </div>
          );
        }

        // Default paragraph
        return <p key={idx}>{renderInlineStyles(trimmed)}</p>;
      })}
    </div>
  );
}

/**
 * Basic inline styles: **bold**, `code`, [link](url)
 */
function renderInlineStyles(text) {
  // Regex splitting by bold, code, and links
  const parts = [];
  let remaining = text;
  let key = 0;

  while (remaining.length > 0) {
    // Bold **text**
    const boldMatch = remaining.match(/\*\*(.*?)\*\*/);
    // Inline code `code`
    const codeMatch = remaining.match(/`([^`]+)`/);
    // Link [text](url)
    const linkMatch = remaining.match(/\[([^\]]+)\]\(([^)]+)\)/);

    // Find the earliest match
    const matches = [
      boldMatch ? { type: 'bold', index: boldMatch.index, length: boldMatch[0].length, content: boldMatch[1] } : null,
      codeMatch ? { type: 'code', index: codeMatch.index, length: codeMatch[0].length, content: codeMatch[1] } : null,
      linkMatch ? { type: 'link', index: linkMatch.index, length: linkMatch[0].length, text: linkMatch[1], url: linkMatch[2] } : null,
    ].filter(Boolean).sort((a, b) => a.index - b.index);

    if (matches.length === 0) {
      parts.push(remaining);
      break;
    }

    const first = matches[0];
    if (first.index > 0) {
      parts.push(remaining.substring(0, first.index));
    }

    if (first.type === 'bold') {
      parts.push(<strong key={key++} className="font-semibold text-foreground">{first.content}</strong>);
    } else if (first.type === 'code') {
      parts.push(<code key={key++} className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-primary">{first.content}</code>);
    } else if (first.type === 'link') {
      const safeUrl = getSafeExternalUrl(first.url);
      if (safeUrl) {
        parts.push(
          <a key={key++} href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-medium inline-flex items-center gap-0.5">
            {first.text}
            <ExternalLink className="h-3 w-3 inline" />
          </a>
        );
      } else {
        parts.push(<span key={key++} className="font-medium text-foreground">{first.text}</span>);
      }
    }

    remaining = remaining.substring(first.index + first.length);
  }

  return parts;
}

export default function StockFlowCopilotModal({ open, onOpenChange }) {
  const { t } = useTranslation();

  const quickPrompts = useMemo(
    () => [
      {
        icon: Package,
        label: t('copilot.quickLowStock', 'Low Stock'),
        query: t(
          'copilot.quickLowStockQuery',
          'Check items with low or zero stock across each warehouse and summarize urgent restock priorities.'
        ),
      },
      {
        icon: Building2,
        label: t('copilot.quickWarehouseOverview', 'Warehouse Overview'),
        query: t(
          'copilot.quickWarehouseOverviewQuery',
          'Summarize total stock balances grouped by warehouse and project.'
        ),
      },
      {
        icon: RefreshCw,
        label: t('copilot.quickRecentWithdrawals', 'Recent Withdrawals'),
        query: t(
          'copilot.quickRecentWithdrawalsQuery',
          'Summarize the latest material withdrawal orders, projects involved, and their current statuses.'
        ),
      },
      {
        icon: AlertTriangle,
        label: t('copilot.quickProcurementTips', 'Procurement Tips'),
        query: t(
          'copilot.quickProcurementTipsQuery',
          'Analyze stock trends and recommend items to reorder or rebalance between warehouses.'
        ),
      },
    ],
    [t]
  );

  const [messages, setMessages] = useState(() => [
    {
      role: 'assistant',
      content: t(
        'copilot.welcomeMessage',
        'Hello! I am **StockFlow Copilot** powered by **Google Gemini 3.5 Flash Lite**.\n\nAsk me about warehouse inventory status, low-stock alerts, or restocking and stock-rebalancing recommendations.'
      ),
      timestamp: new Date(),
    },
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState(null);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [open]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const handleSend = async (queryToSend) => {
    const text = (queryToSend || input).trim();
    if (!text || isLoading) return;

    setInput('');
    const newMsg = { role: 'user', text, timestamp: new Date() };
    const updatedMessages = [...messages, newMsg];
    setMessages(updatedMessages);
    setIsLoading(true);

    try {
      const history = updatedMessages.map(m => ({
        role: m.role,
        text: m.role === 'user' ? m.text : m.content
      }));

      const res = await askStockFlowCopilot({
        query: text,
        conversationHistory: history
      });

      setMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: res.answer,
          timestamp: new Date(),
          source: res.source,
          model: res.model
        }
      ]);
    } catch (err) {
      toast.error(
        t('copilot.apiErrorToast', {
          message: err.message || '',
          defaultValue: `Failed to fetch response from Gemini API: ${err.message || ''}`,
        })
      );
      setMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: t('copilot.processingError', {
            message: err.message || t('copilot.tryAgainHint', 'Please try again'),
            defaultValue: `Processing error: ${err.message || 'Please try again'}`,
          }),
          timestamp: new Date(),
          isError: true
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = (content, index) => {
    navigator.clipboard.writeText(content);
    setCopiedIndex(index);
    toast.success(t('copilot.copiedToast', 'Response copied'));
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const handleClearHistory = () => {
    setMessages([
      {
        role: 'assistant',
        content: t(
          'copilot.clearedMessage',
          'Conversation history cleared. How can I help you inspect your inventory today?'
        ),
        timestamp: new Date()
      }
    ]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl sm:max-h-[85dvh] h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden border-border bg-card">
        {/* Header */}
        <DialogHeader className="p-4 border-b border-border bg-card/60 backdrop-blur-xs flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center border border-primary/20 shadow-xs">
              <Sparkles className="h-5 w-5 animate-pulse text-amber-500" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <DialogTitle className="text-base font-bold">
                  {t('copilot.title', 'StockFlow Copilot')}
                </DialogTitle>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  Gemini 3.5 Flash Lite
                </span>
              </div>
              <DialogDescription className="text-xs text-muted-foreground">
                {t('copilot.subtitle', 'Intelligent warehouse inventory analysis & search assistant')}
              </DialogDescription>
            </div>
          </div>

          <div className="flex items-center gap-1 mr-6">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 sm:h-8 sm:w-8 text-muted-foreground hover:text-foreground"
              title={t('copilot.clearHistory', 'Clear conversation')}
              aria-label={t('copilot.clearHistory', 'Clear conversation')}
              onClick={handleClearHistory}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </DialogHeader>

        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((msg, index) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={index}
                className={cn('flex items-start gap-3', isUser ? 'flex-row-reverse' : 'flex-row')}
              >
                {/* Avatar Icon */}
                <div
                  className={cn(
                    'h-7 w-7 rounded-full flex items-center justify-center shrink-0 text-xs shadow-xs',
                    isUser
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'bg-muted border border-border text-primary'
                  )}
                >
                  {isUser ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
                </div>

                {/* Message Bubble */}
                <div
                  className={cn(
                    'group relative max-w-[85%] rounded-2xl px-4 py-3 shadow-xs',
                    isUser
                      ? 'bg-primary text-primary-foreground rounded-tr-xs'
                      : 'bg-muted/40 border border-border/80 text-foreground rounded-tl-xs'
                  )}
                >
                  {isUser ? (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {msg.text}
                    </p>
                  ) : msg.isError ? (
                    <div className="flex items-start gap-2 text-destructive">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <FormattedMarkdown content={msg.content} />
                    </div>
                  ) : (
                    <FormattedMarkdown content={msg.content} />
                  )}

                  {/* Message Action Footer (for Assistant) */}
                  {!isUser && (
                    <div className="mt-2.5 pt-1.5 border-t border-border/40 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-1 font-mono text-[10px]">
                        <Sparkles className="h-3 w-3 text-amber-500" />
                        {msg.model || 'gemini-3.5-flash-lite'}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="min-h-[44px] min-w-[44px] sm:min-h-7 sm:min-w-7 sm:h-7 sm:w-7 opacity-80 hover:opacity-100"
                        title={t('copilot.copyMessage', 'Copy response')}
                        aria-label={t('copilot.copyMessage', 'Copy response')}
                        onClick={() => handleCopy(msg.content, index)}
                      >
                        {copiedIndex === index ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Thinking / Loading indicator */}
          {isLoading && (
            <div className="flex items-center gap-3" role="status" aria-live="polite">
              <div className="h-7 w-7 rounded-full bg-muted border border-border text-primary flex items-center justify-center">
                <Bot className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
              </div>
              <div className="bg-muted/40 border border-border/80 rounded-2xl rounded-tl-xs px-4 py-2.5 flex items-center gap-2 text-xs text-muted-foreground shadow-xs">
                <Sparkles className="h-3.5 w-3.5 text-amber-500 animate-bounce" aria-hidden="true" />
                <span>{t('copilot.thinking', 'Analyzing warehouse inventory with Gemini Flash Lite...')}</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Quick Suggestion Chips */}
        <div className="px-4 py-2 border-t border-border/60 bg-card/40 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {quickPrompts.map((item, idx) => {
            const PromptIcon = item.icon;
            return (
              <button
                key={idx}
                type="button"
                disabled={isLoading}
                onClick={() => handleSend(item.query)}
                className="shrink-0 inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 min-h-[36px] sm:min-h-7 rounded-full border border-border bg-background hover:bg-accent hover:text-accent-foreground text-muted-foreground transition-colors cursor-pointer disabled:opacity-50"
              >
                <PromptIcon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-3 border-t border-border bg-card flex items-center gap-2"
        >
          <Input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label={t('copilot.inputAria', 'Ask StockFlow Copilot')}
            placeholder={t('copilot.inputPlaceholder', 'Ask about stock, e.g. "Which warehouses have LAN cables left?"...')}
            disabled={isLoading}
            className="flex-1 bg-background"
          />
          <Button
            type="submit"
            disabled={isLoading || !input.trim()}
            aria-label={t('copilot.send', 'Send')}
            className="shrink-0 gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('copilot.send', 'Send')}</span>
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
