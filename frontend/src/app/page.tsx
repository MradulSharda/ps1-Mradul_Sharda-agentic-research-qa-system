"use client";

import React, { useState, useEffect, useRef } from "react";
import { 
  Plus, 
  MessageSquare, 
  UploadCloud, 
  FileText, 
  Trash2, 
  Send, 
  X, 
  Sparkles, 
  ChevronRight, 
  Check, 
  Loader2,
  File,
  Filter,
  ArrowRight,
  LogOut,
  Lock,
  Mail,
  Download,
  Eye
} from "lucide-react";
import { supabase } from "../lib/supabase";

// API Base URL - Configured to talk to FastAPI
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface Document {
  id: string;
  name: string;
  total_pages: number;
  created_at: string;
}

interface Chat {
  id: string;
  title: string;
  created_at: string;
}

interface Citation {
  document_id: string;
  document_name: string;
  page_number: number;
  snippet: string;
}

interface Message {
  id: string;
  role: "user" | "assistant" | "error";
  content: string;
  citations: Citation[];
  created_at: string;
}

const findBestCitationMatch = (citations: Citation[], docNameInText: string): Citation | null => {
  const clean = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const target = clean(docNameInText);
  if (!target) return null;

  // 1. Try exact match
  let match = citations.find(c => clean(c.document_name) === target);
  if (match) return match;

  // 2. Try match where target is a sub-word of document_name or vice-versa, prioritizing closest length
  const candidates = citations.filter(c => {
    const cName = clean(c.document_name);
    return cName.includes(target) || target.includes(cName);
  });

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      const lenA = Math.abs(clean(a.document_name).length - target.length);
      const lenB = Math.abs(clean(b.document_name).length - target.length);
      return lenA - lenB;
    });
    return candidates[0];
  }

  return null;
};

const findBestDocumentMatch = (docs: Document[], docNameInText: string): Document | null => {
  const clean = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const target = clean(docNameInText);
  if (!target) return null;

  // 1. Try exact match
  let match = docs.find(d => clean(d.name) === target);
  if (match) return match;

  // 2. Try match where target is a sub-word of document_name or vice-versa, prioritizing closest length
  const candidates = docs.filter(d => {
    const dName = clean(d.name);
    return dName.includes(target) || target.includes(dName);
  });

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      const lenA = Math.abs(clean(a.name).length - target.length);
      const lenB = Math.abs(clean(b.name).length - target.length);
      return lenA - lenB;
    });
    return candidates[0];
  }

  return null;
};

export default function Workspace() {
  // Auth States
  const [user, setUser] = useState<any>(null);
  const [sessionToken, setSessionToken] = useState<string>("");
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [authProcess, setAuthProcess] = useState(false);

  // Database States
  const [documents, setDocuments] = useState<Document[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  
  // Selection and Filter States
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  
  // UI Loading & Interaction States
  const [inputText, setInputText] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStep, setUploadStep] = useState<"idle" | "reading" | "embedding" | "indexing" | "success">("idle");
  const [isSending, setIsSending] = useState(false);
  
  // PDF Viewer Drawer States
  const [pdfViewerOpen, setPdfViewerOpen] = useState(false);
  const [pdfViewerState, setPdfViewerState] = useState<{
    docId: string;
    docName: string;
    pageNumber: number;
  } | null>(null);

  // Research Agent States
  const [workspaceMode, setWorkspaceMode] = useState<"chat" | "research">("chat");
  const [researchTopic, setResearchTopic] = useState("");
  const [activeEngine, setActiveEngine] = useState<"Tavily Search" | "DuckDuckGo (Free)">("Tavily Search");
  const [researchLogs, setResearchLogs] = useState<string[]>([]);
  const [isResearching, setIsResearching] = useState(false);
  const [completedReport, setCompletedReport] = useState<{
    docId: string;
    reportMarkdown: string;
    totalPages: number;
  } | null>(null);

  const chatFeedRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const logsConsoleRef = useRef<HTMLDivElement>(null);

  // Auto-scroll chat to bottom
  const scrollToBottom = () => {
    if (chatFeedRef.current) {
      chatFeedRef.current.scrollTo({
        top: chatFeedRef.current.scrollHeight,
        behavior: "smooth"
      });
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isSending]);

  // Listen for authentication changes
  useEffect(() => {
    // Check active session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setSessionToken(session?.access_token ?? "");
      setAuthLoading(false);
    });

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setSessionToken(session?.access_token ?? "");
      setAuthLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Fetch documents and chats once user is logged in
  useEffect(() => {
    if (user) {
      fetchDocuments();
      fetchChats();
    } else {
      setDocuments([]);
      setChats([]);
      setCurrentChatId(null);
    }
  }, [user]);

  // Force reset window scrolling triggered by browser iframe autofocus
  useEffect(() => {
    if (pdfViewerOpen) {
      window.scrollTo(0, 0);
      document.body.scrollTop = 0;
      document.documentElement.scrollTop = 0;
    }
  }, [pdfViewerOpen, pdfViewerState]);

  // Auto-scroll logs console
  useEffect(() => {
    if (logsConsoleRef.current) {
      logsConsoleRef.current.scrollTop = logsConsoleRef.current.scrollHeight;
    }
  }, [researchLogs]);

  // Research execution handler via SSE
  const handleStartResearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchTopic.trim() || isResearching) return;

    setIsResearching(true);
    setActiveEngine("Tavily Search"); // Reset to default preferred engine
    setResearchLogs(["[Agent] Spawning research process..."]);
    setCompletedReport(null);

    const url = `${API_BASE_URL}/api/research?topic=${encodeURIComponent(researchTopic)}&token=${sessionToken}`;
    const eventSource = new EventSource(url);

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "log") {
          setResearchLogs(prev => [...prev, data.message]);
          
          // Parse the engine from logs dynamically
          if (data.message.includes("Active Engine: Tavily Search")) {
            setActiveEngine("Tavily Search");
          } else if (data.message.includes("Active Engine: DuckDuckGo")) {
            setActiveEngine("DuckDuckGo (Free)");
          }
        } else if (data.type === "success") {
          setResearchLogs(prev => [...prev, `[Success] Research complete! Report saved successfully.`]);
          setCompletedReport({
            docId: data.doc_id,
            reportMarkdown: data.report_markdown,
            totalPages: data.total_pages
          });
          setIsResearching(false);
          eventSource.close();
          fetchDocuments();
        } else if (data.type === "error") {
          setResearchLogs(prev => [...prev, `[Error] Agent execution failed: ${data.message}`]);
          setIsResearching(false);
          eventSource.close();
        }
      } catch (err) {
        console.error("Error parsing SSE data:", err);
      }
    };

    eventSource.onerror = (err) => {
      console.error("SSE connection error:", err);
      setResearchLogs(prev => [...prev, "[Error] Lost connection to research server."]);
      setIsResearching(false);
      eventSource.close();
    };
  };

  // Fetch messages whenever the active chat changes
  useEffect(() => {
    if (currentChatId && user) {
      fetchMessages(currentChatId);
    } else {
      setMessages([]);
    }
  }, [currentChatId, user]);

  const getAuthHeaders = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return {
      "Authorization": `Bearer ${session?.access_token || ""}`,
    };
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) return;

    setAuthProcess(true);
    setAuthMessage("");

    try {
      if (authMode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setAuthMessage("Account created successfully! You can now sign in.");
      }
    } catch (err: any) {
      setAuthMessage(err.message || "An authentication error occurred.");
    } finally {
      setAuthProcess(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setPdfViewerOpen(false);
    setPdfViewerState(null);
  };

  const fetchDocuments = async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/api/documents`, { headers });
      if (res.ok) {
        const data = await res.json();
        setDocuments(data);
        // By default, select all documents for querying
        if (data.length > 0 && selectedDocIds.length === 0) {
          setSelectedDocIds(data.map((d: Document) => d.id));
        }
      }
    } catch (err) {
      console.error("Error fetching documents:", err);
    }
  };

  const fetchChats = async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/api/chats`, { headers });
      if (res.ok) {
        const data = await res.json();
        setChats(data);
        if (data.length > 0 && !currentChatId) {
          setCurrentChatId(data[0].id);
        }
      }
    } catch (err) {
      console.error("Error fetching chats:", err);
    }
  };

  const fetchMessages = async (chatId: string) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/api/chats/${chatId}/messages`, { headers });
      if (res.ok) {
        const data = await res.json();
        setMessages(data);
      }
    } catch (err) {
      console.error("Error fetching messages:", err);
    }
  };

  // Chat Actions
  const handleStartNewChat = async () => {
    try {
      const title = `Workspace Chat (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/api/chats`, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ title }),
      });
      if (res.ok) {
        const data = await res.json();
        setChats(prev => [data, ...prev]);
        setCurrentChatId(data.id);
      }
    } catch (err) {
      console.error("Error creating chat:", err);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isSending || !currentChatId) return;

    const userText = inputText;
    setInputText("");
    setIsSending(true);

    // Optimistically update user message
    const tempUserMsg: Message = {
      id: Math.random().toString(),
      role: "user",
      content: userText,
      citations: [],
      created_at: new Date().toISOString()
    };
    setMessages(prev => [...prev, tempUserMsg]);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/api/chats/${currentChatId}/message`, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          content: userText,
          filter_document_ids: selectedDocIds.length > 0 ? selectedDocIds : null
        })
      });

      if (res.ok) {
        const reply = await res.json();
        fetchMessages(currentChatId);
      } else {
        let errorMsg = "Failed to send message to API";
        try {
          const errorData = await res.json();
          if (errorData?.detail) {
            errorMsg = errorData.detail;
          }
        } catch (_) {}
        
        // Add error message to feed instead of console.error crash
        const tempErrorMsg: Message = {
          id: Math.random().toString(),
          role: "error",
          content: errorMsg,
          citations: [],
          created_at: new Date().toISOString()
        };
        setMessages(prev => [...prev, tempErrorMsg]);
        setIsSending(false);
      }
    } catch (err: any) {
      console.error("Error sending message:", err);
      const tempErrorMsg: Message = {
        id: Math.random().toString(),
        role: "error",
        content: err?.message || "Lost connection to the server. Please check your network and try again.",
        citations: [],
        created_at: new Date().toISOString()
      };
      setMessages(prev => [...prev, tempErrorMsg]);
      setIsSending(false);
    } finally {
      setIsSending(false);
    }
  };

  // Document Upload handlers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      await uploadFile(file);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      await uploadFile(file);
    }
  };

  const uploadFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      alert("Only PDF files are supported.");
      return;
    }

    setIsUploading(true);
    setUploadStep("reading");

    const formData = new FormData();
    formData.append("file", file);

    try {
      // Simulate chunk-by-chunk progress logs for rich visual aesthetic
      setTimeout(() => setUploadStep("embedding"), 800);
      setTimeout(() => setUploadStep("indexing"), 1800);

      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/api/upload`, {
        method: "POST",
        headers: headers,
        body: formData,
      });

      if (res.ok) {
        const newDoc = await res.json();
        setUploadStep("success");
        setTimeout(() => {
          setIsUploading(false);
          setUploadStep("idle");
          fetchDocuments();
        }, 1000);
        // Include new document in queries automatically
        setSelectedDocIds(prev => [...prev, newDoc.id]);
      } else {
        const errorData = await res.json();
        alert(errorData.detail || "Upload failed");
        setIsUploading(false);
        setUploadStep("idle");
      }
    } catch (err) {
      console.error("Error uploading file:", err);
      alert("Network error uploading file");
      setIsUploading(false);
      setUploadStep("idle");
    }
  };

  const handleDeleteDocument = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this document?")) return;

    try {
       const headers = await getAuthHeaders();
       const res = await fetch(`${API_BASE_URL}/api/documents/${id}`, {
         method: "DELETE",
         headers
       });
       if (res.ok) {
         setDocuments(prev => prev.filter(d => d.id !== id));
         setSelectedDocIds(prev => prev.filter(i => i !== id));
         if (pdfViewerState?.docId === id) {
           setPdfViewerOpen(false);
           setPdfViewerState(null);
         }
       }
     } catch (err) {
       console.error("Error deleting document:", err);
     }
   };

  const handleDeleteChat = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this conversation?")) return;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}/api/chats/${id}`, {
        method: "DELETE",
        headers
      });
      if (res.ok) {
        setChats(prev => prev.filter(c => c.id !== id));
        if (currentChatId === id) {
          const remaining = chats.filter(c => c.id !== id);
          if (remaining.length > 0) {
            setCurrentChatId(remaining[0].id);
          } else {
            setCurrentChatId(null);
          }
        }
      }
    } catch (err) {
      console.error("Error deleting chat:", err);
    }
  };

  const toggleDocSelection = (id: string) => {
    setSelectedDocIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleAllDocs = () => {
    if (selectedDocIds.length === documents.length) {
      setSelectedDocIds([]);
    } else {
      setSelectedDocIds(documents.map(d => d.id));
    }
  };

  // PDF Viewer trigger helper
  const openPdfViewer = (docId: string, docName: string, pageNumber: number) => {
    // If no direct ID was passed, look it up in local documents matching the name
    let finalDocId = docId;
    if (!finalDocId) {
      const found = findBestDocumentMatch(documents, docName);
      if (found) finalDocId = found.id;
    }
    
    if (finalDocId) {
      setPdfViewerState({ docId: finalDocId, docName, pageNumber });
      setPdfViewerOpen(true);
    } else {
      alert(`Could not open document "${docName}" (might have been deleted).`);
    }
  };

  // Citation highlighter for Markdown
  const renderMessageContent = (text: string, citations: Citation[]) => {
    const lines = text.split("\n");
    const contentElements: React.ReactNode[] = [];
    let currentListItems: React.ReactNode[] = [];

    const parseCitationsInline = (lineText: string, lineKey: string) => {
      // Split by any bracketed text, keeping the brackets in the split array
      const parts = lineText.split(/(\[[^\]]+\])/g);
      if (parts.length === 1) return <span key={lineKey}>{lineText}</span>;

      const inlineElements: React.ReactNode[] = [];
      
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part) continue;

        if (i % 2 === 0) {
          // Even indices are plain text
          inlineElements.push(<span key={`${lineKey}-txt-${i}`}>{part}</span>);
        } else {
          // Odd indices are bracketed text like [something]
          const innerText = part.slice(1, -1).trim();
          const simpleMatch = innerText.match(/^([0-9,\s,]+)$/);

          if (simpleMatch) {
            const nums = simpleMatch[1].split(",");
            const buttons: React.ReactNode[] = [];
            
            for (let idx = 0; idx < nums.length; idx++) {
              const numStr = nums[idx].trim();
              if (!numStr) continue;
              const num = parseInt(numStr);
              
              if (!isNaN(num) && citations && citations[num - 1]) {
                const matchedCitation = citations[num - 1];
                const docId = matchedCitation.document_id || "";
                const finalDocName = matchedCitation.document_name || "Document";
                const pageNum = matchedCitation.page_number || 1;
                
                buttons.push(
                  <button
                    key={`${lineKey}-cite-sim-${i}-${idx}`}
                    onClick={() => openPdfViewer(docId, finalDocName, pageNum)}
                    className="inline-flex items-center mx-1 px-2 py-0.5 rounded text-xs font-semibold bg-violet-950/80 hover:bg-violet-900 border border-violet-800/40 text-violet-300 cursor-pointer transition-all shadow-sm transform hover:scale-105 active:scale-95"
                    title={matchedCitation.snippet || `Jump to ${finalDocName} Page ${pageNum}`}
                  >
                    <FileText className="w-3.5 h-3.5 mr-1" />
                    {pageNum}
                  </button>
                );
              } else {
                buttons.push(<span key={`${lineKey}-cite-fail-${i}-${idx}`}>[{numStr}]</span>);
              }
            }
            
            if (buttons.length > 0) {
              inlineElements.push(...buttons);
            } else {
              inlineElements.push(<span key={`${lineKey}-raw-${i}`}>{part}</span>);
            }
          } else {
            // Check for detailed/multi-detailed citations separated by semicolons
            const subParts = innerText.split(";");
            const pageButtons: React.ReactNode[] = [];
            
            for (let sIdx = 0; sIdx < subParts.length; sIdx++) {
              const subPart = subParts[sIdx].trim();
              if (!subPart) continue;
              
              const detailedMatch = subPart.match(/^(.+?),?\s*(?:Page|Pages|Pg|p\.|pp\.)\s*:?\s*([\d\s,\-\&and]+)$/i);
              if (detailedMatch) {
                const docNameInText = detailedMatch[1].trim();
                const pagesText = detailedMatch[2] || "1";
                const pageParts = pagesText.split(/[^\d]+/);
                
                // Find matching citation & document
                const matchedCitation = findBestCitationMatch(citations, docNameInText);
                let docId = matchedCitation?.document_id || "";
                let finalDocName = matchedCitation?.document_name || docNameInText;
                
                if (!docId) {
                  const found = findBestDocumentMatch(documents, docNameInText);
                  if (found) {
                    docId = found.id;
                    finalDocName = found.name;
                  }
                }
                
                for (let pIdx = 0; pIdx < pageParts.length; pIdx++) {
                  const pageStr = pageParts[pIdx].trim();
                  if (!pageStr) continue;
                  const pageNum = parseInt(pageStr);
                  if (isNaN(pageNum)) continue;

                  pageButtons.push(
                    <button
                      key={`${lineKey}-cite-det-${i}-${sIdx}-${pIdx}`}
                      onClick={() => openPdfViewer(docId, finalDocName, pageNum)}
                      className="inline-flex items-center mx-1 px-2 py-0.5 rounded text-xs font-semibold bg-violet-950/80 hover:bg-violet-900 border border-violet-800/40 text-violet-300 cursor-pointer transition-all shadow-sm transform hover:scale-105 active:scale-95"
                      title={matchedCitation?.snippet || `Jump to ${finalDocName} Page ${pageNum}`}
                    >
                      <FileText className="w-3.5 h-3.5 mr-1" />
                      {pageNum}
                    </button>
                  );
                }
              }
            }
            
            if (pageButtons.length > 0) {
              inlineElements.push(...pageButtons);
            } else {
              inlineElements.push(<span key={`${lineKey}-raw-${i}`}>{part}</span>);
            }
          }
        }
      }
      
      return <span key={lineKey}>{inlineElements}</span>;
    };

    const parseMarkdownAndCitations = (lineText: string, lineKey: string) => {
      // First, split by bold markdown **
      const boldParts = lineText.split(/\*\*/g);
      if (boldParts.length === 1) {
        return parseCitationsInline(lineText, lineKey);
      }

      const elements: React.ReactNode[] = [];
      for (let i = 0; i < boldParts.length; i++) {
        const part = boldParts[i];
        if (!part && i % 2 === 0) continue; // Skip empty parts unless they are bold markers
        
        const key = `${lineKey}-bold-${i}`;
        const parsedPart = parseCitationsInline(part, key);
        
        if (i % 2 === 1) {
          // Odd index is bold
          elements.push(
            <strong key={key} className="font-bold text-violet-300">
              {parsedPart}
            </strong>
          );
        } else {
          elements.push(<span key={key}>{parsedPart}</span>);
        }
      }
      return <span key={lineKey}>{elements}</span>;
    };

    for (let j = 0; j < lines.length; j++) {
      const line = lines[j];
      const stripped = line.trim();

      const listMatch = stripped.match(/^[\*\-]\s+(.*)/);
      if (listMatch) {
        // It's a list item
        const itemContent = listMatch[1];
        currentListItems.push(
          <li key={`li-${j}`} className="list-disc list-inside ml-4 pl-1 mb-1 leading-relaxed text-zinc-200">
            {parseMarkdownAndCitations(itemContent, `li-content-${j}`)}
          </li>
        );
      } else {
        // If we were building a list, push it now
        if (currentListItems.length > 0) {
          contentElements.push(
            <ul key={`ul-${j}`} className="my-2 space-y-1 text-zinc-200">
              {currentListItems}
            </ul>
          );
          currentListItems = [];
        }
        
        if (stripped) {
          contentElements.push(
            <p key={`p-${j}`} className="mb-2 leading-relaxed text-zinc-200">
              {parseMarkdownAndCitations(line, `p-content-${j}`)}
            </p>
          );
        } else if (j < lines.length - 1) {
          contentElements.push(<div key={`br-${j}`} className="h-2" />);
        }
      }
    }

    if (currentListItems.length > 0) {
      contentElements.push(
        <ul key={`ul-end`} className="my-2 space-y-1 text-zinc-200">
          {currentListItems}
        </ul>
      );
    }

    return <div className="space-y-1 whitespace-pre-wrap select-text">{contentElements}</div>;
  };

  if (authLoading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-zinc-950 text-white relative">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-violet-950/15 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-indigo-950/15 blur-[120px]" />
        <div className="flex flex-col items-center gap-3 z-10">
          <Loader2 className="w-10 h-10 text-violet-500 animate-spin" />
          <p className="text-sm font-semibold tracking-wider animate-pulse text-zinc-400">Loading RetrievalResearchCopilot...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-zinc-950 relative overflow-hidden font-sans">
        <div className="absolute top-[-10%] left-[-10%] w-[60%] h-[60%] rounded-full bg-violet-950/20 blur-[130px] pointer-events-none" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] rounded-full bg-indigo-950/20 blur-[130px] pointer-events-none" />
        
        <div className="w-[400px] p-8 rounded-2xl border border-white/5 bg-slate-900/40 backdrop-blur-xl shadow-2xl z-10 flex flex-col gap-6">
          <div className="flex flex-col items-center gap-2">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-violet-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-xl font-bold tracking-wider bg-clip-text text-transparent bg-gradient-to-r from-white via-zinc-200 to-zinc-400 mt-2">
              RETRIEVAL RESEARCH COPILOT
            </h1>
            <p className="text-xs text-zinc-500 uppercase tracking-widest font-semibold leading-none">
              Welcome
            </p>
          </div>

          <div className="grid grid-cols-2 p-1 bg-white/5 rounded-lg border border-white/5 text-center text-xs font-semibold">
            <button
              onClick={() => { setAuthMode("signin"); setAuthMessage(""); }}
              className={`py-2 rounded-md transition-colors cursor-pointer ${
                authMode === "signin" ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Sign In
            </button>
            <button
              onClick={() => { setAuthMode("signup"); setAuthMessage(""); }}
              className={`py-2 rounded-md transition-colors cursor-pointer ${
                authMode === "signup" ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuth} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider pl-1">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3 top-3.5 w-4 h-4 text-zinc-500" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  required
                  className="w-full bg-black/40 border border-white/5 rounded-xl py-3 pl-10 pr-4 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider pl-1">Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-3.5 w-4 h-4 text-zinc-500" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full bg-black/40 border border-white/5 rounded-xl py-3 pl-10 pr-4 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500"
                />
              </div>
            </div>

            {authMessage && (
              <p className={`text-xs pl-1 font-semibold text-center leading-normal ${
                authMessage.toLowerCase().includes("success") ? "text-emerald-400" : "text-rose-400"
              }`}>
                {authMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={authProcess}
              className="w-full py-3 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-xl text-xs font-bold tracking-wider uppercase shadow-lg shadow-violet-500/10 cursor-pointer transition-all hover:scale-102 active:scale-98 disabled:opacity-50 flex items-center justify-center gap-2 mt-2"
            >
              {authProcess ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  {authMode === "signin" ? "Sign In" : "Create Account"}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-zinc-950 font-sans relative">
      {/* Decorative Blur Blobs */}
      <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-violet-950/15 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-indigo-950/15 blur-[120px] pointer-events-none" />
      
      {/* Left Sidebar */}
      <aside className="w-80 flex-shrink-0 flex flex-col h-full border-r border-white/5 glass-panel z-10">
        {/* Workspace Title */}
        <div className="p-5 border-b border-white/5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-violet-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
              <Sparkles className="w-4.5 h-4.5 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-wider bg-clip-text text-transparent bg-gradient-to-r from-white via-zinc-200 to-zinc-400">
                RETRIEVAL RESEARCH
              </h1>
              <p className="text-[10px] text-zinc-500 font-semibold uppercase tracking-wider">
                Workspace Copilot
              </p>
            </div>
          </div>
          <button 
            onClick={handleStartNewChat}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white transition-colors border border-white/5 cursor-pointer"
            title="Start new conversation"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Upload Section */}
        <div className="p-4 border-b border-white/5">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".pdf"
            className="hidden"
          />
          
          <div
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all duration-200 ${
              dragActive 
                ? "border-violet-500 bg-violet-950/20 shadow-inner shadow-violet-500/5" 
                : "border-white/10 bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/20"
            }`}
          >
            {isUploading ? (
              <div className="flex flex-col items-center justify-center py-2">
                <Loader2 className="w-8 h-8 text-violet-500 animate-spin mb-3" />
                <p className="text-xs font-semibold text-zinc-300">
                  {uploadStep === "reading" && "Parsing document..."}
                  {uploadStep === "embedding" && "Vectorizing pages..."}
                  {uploadStep === "indexing" && "Indexing database..."}
                  {uploadStep === "success" && "Successfully indexed!"}
                </p>
                <div className="w-24 bg-white/5 h-1.5 rounded-full overflow-hidden mt-3 border border-white/5">
                  <div 
                    className={`h-full bg-violet-600 rounded-full transition-all duration-500 ${
                      uploadStep === "reading" ? "w-[25%]" :
                      uploadStep === "embedding" ? "w-[60%]" :
                      uploadStep === "indexing" ? "w-[90%]" : "w-full"
                    }`}
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-2">
                <UploadCloud className="w-8 h-8 text-zinc-400 mb-2 transition-transform duration-200 group-hover:scale-110" />
                <p className="text-xs font-bold text-zinc-300">Upload your PDF</p>
                <p className="text-[10px] text-zinc-500 mt-1">Drag & drop or click to browse</p>
              </div>
            )}
          </div>
        </div>

        {/* Selected Documents Section */}
        <div className={`p-4 border-b border-white/5 flex flex-col min-h-0 flex-1 ${workspaceMode === "chat" ? "max-h-[35%]" : "max-h-[75%]"}`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5" />
              Documents ({documents.length})
            </span>
            {documents.length > 0 && (
              <button 
                onClick={toggleAllDocs}
                className="text-[10px] font-bold text-violet-400 hover:text-violet-300 cursor-pointer transition-colors"
              >
                {selectedDocIds.length === documents.length ? "Deselect All" : "Select All"}
              </button>
            )}
          </div>
          
          <div className="overflow-y-auto space-y-1.5 flex-1 pr-1">
            {documents.length === 0 ? (
              <div className="text-center py-8 text-zinc-600 text-xs">
                No documents uploaded.
              </div>
            ) : (
              documents.map(doc => {
                const isSelected = selectedDocIds.includes(doc.id);
                return (
                  <div
                    key={doc.id}
                    onClick={() => toggleDocSelection(doc.id)}
                    className={`flex items-center justify-between p-2.5 rounded-lg border text-left cursor-pointer transition-all duration-200 ${
                      isSelected
                        ? "bg-violet-950/20 border-violet-800/40 text-zinc-200"
                        : "bg-white/[0.01] border-white/5 text-zinc-400 hover:bg-white/[0.02]"
                    }`}
                  >
                    <div className="flex items-center gap-2 overflow-hidden flex-1 mr-2">
                      <div className={`p-1.5 rounded-md ${isSelected ? "bg-violet-500/20 text-violet-300" : "bg-white/5 text-zinc-500"}`}>
                        <File className="w-3.5 h-3.5" />
                      </div>
                      <div className="overflow-hidden flex-1">
                        <p className="text-xs font-medium truncate leading-none mb-1">{doc.name}</p>
                        <p className="text-[10px] text-zinc-500 font-medium">{doc.total_pages} pages</p>
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => openPdfViewer(doc.id, doc.name, 1)}
                        className="p-1 rounded hover:bg-white/5 text-zinc-500 hover:text-violet-400 transition-colors cursor-pointer"
                        title="View PDF"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <a
                        href={`${API_BASE_URL}/api/documents/${doc.id}/file?token=${sessionToken}`}
                        download={doc.name}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1 rounded hover:bg-white/5 text-zinc-500 hover:text-violet-400 transition-colors cursor-pointer flex items-center justify-center"
                        title="Download PDF"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      
                      <button
                        onClick={(e) => handleDeleteDocument(doc.id, e)}
                        className="p-1 rounded hover:bg-white/5 text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer"
                        title="Delete document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Chats History List */}
        {workspaceMode === "chat" && (
          <div className="p-4 flex flex-col flex-1 min-h-0 max-h-[35%] border-t border-white/5 bg-black/[0.08]">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 mb-2 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5" />
              Conversations
            </span>
            
            <div className="overflow-y-auto space-y-1 pr-1 flex-1">
              {chats.length === 0 ? (
                <div className="text-center py-8 text-zinc-600 text-xs">
                  No conversations yet.
                </div>
              ) : (
                chats.map(chat => {
                  const isActive = chat.id === currentChatId;
                  return (
                    <div
                      key={chat.id}
                      onClick={() => setCurrentChatId(chat.id)}
                      className={`flex items-center justify-between p-2.5 rounded-lg border text-left cursor-pointer transition-all duration-200 ${
                        isActive
                          ? "bg-white/10 border-white/10 text-white font-medium shadow-sm"
                          : "bg-white/[0.01] border-white/5 text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 overflow-hidden flex-1 mr-2">
                        <MessageSquare className={`w-3.5 h-3.5 ${isActive ? "text-violet-400" : "text-zinc-500"} flex-shrink-0`} />
                        <span className="text-xs truncate leading-none">{chat.title}</span>
                      </div>
                      
                      <button
                        onClick={(e) => handleDeleteChat(chat.id, e)}
                        className="p-1.5 rounded hover:bg-white/5 text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer flex-shrink-0"
                        title="Delete conversation"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* User Profile & Sign Out Section */}
        <div className="p-4 border-t border-white/5 bg-black/40 flex items-center justify-between gap-3 mt-auto">
          <div className="flex items-center gap-2 overflow-hidden flex-1">
            <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-white/5 flex items-center justify-center flex-shrink-0">
              <span className="text-xs font-bold text-violet-400 uppercase">
                {user?.email?.[0] || "U"}
              </span>
            </div>
            <div className="overflow-hidden flex-1">
              <p className="text-xs font-medium text-zinc-300 truncate leading-none mb-1">
                {user?.email || "User"}
              </p>
              <p className="text-[9px] font-bold text-zinc-500 uppercase tracking-wider">
                Logged In
              </p>
            </div>
          </div>
          <button
            onClick={handleSignOut}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-950/30 text-zinc-400 hover:text-rose-400 border border-white/5 hover:border-rose-900/30 transition-colors cursor-pointer flex-shrink-0"
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Chat Area */}
      <main className="flex-1 flex flex-col h-full overflow-hidden relative">
        {/* Top Header */}
        <header className="h-16 flex items-center justify-between px-6 border-b border-white/5 bg-zinc-950/80 backdrop-blur-md z-10">
          <div className="flex-1 min-w-0">
            {workspaceMode === "chat" ? (
              currentChatId ? (
                <>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Active Session</h2>
                  <p className="text-sm font-semibold text-white truncate max-w-[200px]">
                    {chats.find(c => c.id === currentChatId)?.title || "Chat"}
                  </p>
                </>
              ) : (
                <p className="text-sm font-semibold text-white">Select or create a conversation</p>
              )
            ) : (
              <>
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Agent Interface</h2>
                <p className="text-sm font-semibold text-white">Autonomous Deep Research</p>
              </>
            )}
          </div>

          {/* Mode Selector */}
          <div className="flex bg-white/5 rounded-lg border border-white/5 p-0.5 text-xs font-semibold mx-4">
            <button
              onClick={() => setWorkspaceMode("chat")}
              className={`px-3.5 py-1.5 rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${
                workspaceMode === "chat" ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Workspace Q&A
            </button>
            <button
              onClick={() => setWorkspaceMode("research")}
              className={`px-3.5 py-1.5 rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${
                workspaceMode === "research" ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Deep Research
            </button>
          </div>
          
          {/* Active Filter Indicators */}
          <div className="flex-1 flex justify-end">
            {workspaceMode === "chat" && documents.length > 0 && (
              <span className="text-[11px] font-semibold text-zinc-400 bg-white/5 px-2.5 py-1 rounded-full border border-white/5">
                Querying {selectedDocIds.length === documents.length ? "All Documents" : `${selectedDocIds.length}/${documents.length} Docs`}
              </span>
            )}
          </div>
        </header>

        {workspaceMode === "chat" ? (
          <>
            {/* Scrollable Chat Feed */}
            <div ref={chatFeedRef} className="flex-1 overflow-y-auto p-6 space-y-6 bg-zinc-950/20">
              {!currentChatId ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6">
                  <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center border border-white/5 mb-4">
                    <MessageSquare className="w-6 h-6 text-zinc-400" />
                  </div>
                  <h3 className="text-sm font-bold text-white mb-1">No Chat Selected</h3>
                  <p className="text-xs text-zinc-500 max-w-xs">
                    Choose an active conversation from the sidebar or start a new one to begin chatting.
                  </p>
                  <button
                    onClick={handleStartNewChat}
                    className="mt-4 px-4 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-lg text-xs font-semibold shadow-md shadow-violet-500/10 cursor-pointer transition-all hover:scale-102 active:scale-98"
                  >
                    Create Conversation
                  </button>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-violet-500/10 to-indigo-500/10 border border-violet-500/20 flex items-center justify-center mb-5 animate-pulse">
                    <Sparkles className="w-6 h-6 text-violet-400" />
                  </div>
                  <h3 className="text-base font-bold text-zinc-200 mb-2">Ask a Question</h3>
                  <p className="text-xs text-zinc-500 max-w-sm leading-relaxed">
                    Upload a document on the left, then ask the copilot questions. The answers will cite specific page locations inside your document.
                  </p>
                  {documents.length === 0 && (
                    <div className="mt-4 p-3 bg-violet-950/10 border border-violet-800/20 rounded-xl max-w-xs text-[11px] text-violet-300 leading-normal">
                      ⚠️ Please upload at least one PDF in the sidebar before searching.
                    </div>
                  )}
                </div>
              ) : (
                messages.map(msg => {
                  if (msg.role === "error") {
                    return (
                      <div key={msg.id} className="flex justify-center my-3">
                        <div className="bg-rose-950/20 border border-rose-800/20 text-rose-300 text-xs px-4 py-3 rounded-2xl max-w-[80%] flex items-start gap-2.5 leading-relaxed shadow-sm">
                          <span className="text-sm mt-0.5">⚠️</span>
                          <span className="font-medium">{msg.content}</span>
                        </div>
                      </div>
                    );
                  }
                  const isUser = msg.role === "user";
                  return (
                    <div 
                      key={msg.id}
                      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                    >
                      <div className={`max-w-[80%] flex flex-col ${isUser ? "items-end" : "items-start"}`}>
                        {/* Role Header */}
                        <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider mb-1.5 px-1">
                          {isUser ? "You" : "Assistant Copilot"}
                        </span>
                        
                        {/* Message Bubble */}
                        <div 
                          className={`p-4 rounded-2xl shadow-sm text-sm border ${
                            isUser 
                              ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white border-violet-500/20 rounded-tr-none" 
                              : "bg-white/[0.03] border-white/5 text-zinc-200 rounded-tl-none leading-relaxed"
                          }`}
                        >
                          {isUser ? (
                            <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                          ) : (
                            renderMessageContent(msg.content, msg.citations)
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              
              {/* Sending State / Thinking indicator */}
              {isSending && (
                <div className="flex justify-start">
                  <div className="flex flex-col items-start">
                    <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider mb-1.5 px-1">
                      Assistant Copilot
                    </span>
                    <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/5 text-zinc-400 rounded-tl-none flex items-center gap-2">
                      <Loader2 className="w-4 h-4 text-violet-400 animate-spin" />
                      <span className="text-xs font-semibold animate-pulse">Running retrieval and reasoning...</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Floating Bottom Input Bar */}
            <div className="p-6 bg-gradient-to-t from-zinc-950 via-zinc-950 to-transparent">
              <form onSubmit={handleSendMessage} className="max-w-3xl mx-auto relative">
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={!currentChatId || isSending}
                  placeholder={
                    !currentChatId
                      ? "Select a conversation first..."
                      : documents.length === 0
                      ? "Upload a document in the sidebar to begin..."
                      : "Ask a question about the documents..."
                  }
                  className="w-full glass-input text-white rounded-xl py-4 pl-5 pr-14 text-sm shadow-xl placeholder:text-zinc-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!currentChatId || isSending || !inputText.trim()}
                  className="absolute right-2 top-2 bottom-2 w-11 rounded-lg bg-gradient-to-tr from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white flex items-center justify-center transition-all shadow-md shadow-violet-500/10 cursor-pointer hover:scale-102 active:scale-98 disabled:opacity-40 disabled:scale-100"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </>
        ) : (
          /* Deep Research Dashboard */
          <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-zinc-950/20 flex flex-col justify-start max-w-4xl mx-auto w-full">
            <div className="flex flex-col gap-2 mt-4 text-center">
              <h3 className="text-lg font-bold text-white tracking-wide">Autonomous Research Station</h3>
              <p className="text-xs text-zinc-400 max-w-lg mx-auto">
                Enter a topic to dispatch an autonomous agent. The agent will formulate queries, scrape top web articles, synthesize its findings, and build a complete indexed report.
              </p>
            </div>

            <form onSubmit={handleStartResearch} className="glass-panel p-6 border border-white/5 rounded-2xl flex flex-col gap-4 shadow-xl">
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider pl-1">Research Target (Topic / Question)</label>
                <input
                  type="text"
                  value={researchTopic}
                  onChange={(e) => setResearchTopic(e.target.value)}
                  placeholder="e.g. Current status of room-temperature superconductors in 2026"
                  required
                  disabled={isResearching}
                  className="w-full bg-black/40 border border-white/5 rounded-xl py-3.5 px-4 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500 disabled:opacity-50"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider pl-1">Status Overview</label>
                <div className="w-full py-3.5 px-4 text-xs bg-black/20 border border-white/5 rounded-xl text-zinc-400 flex items-center justify-between font-medium">
                  <span>Engine: {activeEngine}</span>
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                </div>
              </div>

              <button
                type="submit"
                disabled={isResearching || !researchTopic.trim()}
                className="w-full py-3.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-xl text-xs font-bold tracking-wider uppercase shadow-lg shadow-violet-500/10 cursor-pointer transition-all hover:scale-102 active:scale-98 disabled:opacity-50 flex items-center justify-center gap-2 mt-2"
              >
                {isResearching ? (
                  <>
                    <Loader2 className="w-4.5 h-4.5 animate-spin" />
                    Agent is researching...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4.5 h-4.5" />
                    Deploy Research Agent
                  </>
                )}
              </button>
            </form>

            {/* Terminal Log Console */}
            {researchLogs.length > 0 && (
              <div className="flex flex-col flex-1 min-h-[250px] max-h-[350px] border border-white/5 bg-zinc-950 rounded-2xl overflow-hidden shadow-2xl relative font-mono">
                <div className="h-9 border-b border-white/5 bg-black/40 px-4 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                  </div>
                  <span className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold">Agent Activity Console</span>
                  <div className="w-9" />
                </div>
                
                <div 
                  ref={logsConsoleRef}
                  className="flex-1 p-4 overflow-y-auto text-xs text-zinc-400 space-y-1.5 scrollbar-thin select-text"
                >
                  {researchLogs.map((log, idx) => {
                    const isSuccess = log.includes("[Success]");
                    const isError = log.includes("[Error]");
                    let colorClass = "text-zinc-400";
                    if (isSuccess) colorClass = "text-emerald-400 font-bold";
                    if (isError) colorClass = "text-rose-400 font-bold";
                    if (log.startsWith("[Planner]")) colorClass = "text-cyan-400";
                    if (log.startsWith("[Searcher]")) colorClass = "text-amber-400";
                    if (log.startsWith("[Scraper]")) colorClass = "text-indigo-400";
                    if (log.startsWith("[Synthesizer]")) colorClass = "text-violet-400";
                    if (log.startsWith("[Ingester]")) colorClass = "text-pink-400";
                    
                    return (
                      <p key={idx} className={`${colorClass} leading-relaxed break-words`}>
                        <span className="text-zinc-600 mr-2">&gt;</span>
                        {log}
                      </p>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Synthesized Report Markdown Result View */}
            {completedReport && (
              <div className="glass-panel p-6 border border-white/5 rounded-2xl shadow-xl flex flex-col gap-4 animate-fade-in">
                <div className="flex items-center justify-between border-b border-white/5 pb-3">
                  <div>
                    <h4 className="text-sm font-bold text-white">Compiled Research Report</h4>
                    <p className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mt-0.5">
                      PDF saved • {completedReport.totalPages} pages indexed
                    </p>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    <a
                      href={`${API_BASE_URL}/api/documents/${completedReport.docId}/file?token=${sessionToken}`}
                      download={`Research_Report_${researchTopic.replace(/\s+/g, "_")}.pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg text-xs font-semibold cursor-pointer transition-all hover:scale-102 flex items-center gap-1.5 border border-white/5 shadow"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </a>

                    <button
                      onClick={() => {
                        openPdfViewer(completedReport.docId, `Research Report: ${researchTopic}`, 1);
                      }}
                      className="px-3.5 py-1.5 bg-violet-600 hover:bg-violet-700 text-white rounded-lg text-xs font-semibold cursor-pointer transition-all hover:scale-102 flex items-center gap-1.5 shadow"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View PDF
                    </button>
                  </div>
                </div>
                
                <div className="max-h-[300px] overflow-y-auto p-4 rounded-xl bg-black/30 border border-white/5 text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap select-text font-sans scrollbar-thin">
                  {completedReport.reportMarkdown}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Right Drawer PDF Viewer Panel */}
      <div 
        className={`flex-shrink-0 border-l border-white/5 h-full bg-zinc-950 flex flex-col transition-all duration-300 ease-in-out relative ${
          pdfViewerOpen && pdfViewerState ? "w-[45%] opacity-100" : "w-0 opacity-0 overflow-hidden pointer-events-none"
        }`}
      >
        {pdfViewerOpen && pdfViewerState && (
          <>
            {/* PDF Drawer Header */}
            <div className="h-16 flex-shrink-0 border-b border-white/5 flex items-center justify-between px-5 bg-black/25">
              <div className="flex items-center gap-2 overflow-hidden pr-4">
                <div className="p-1.5 rounded bg-violet-500/10 text-violet-400">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="overflow-hidden">
                  <h3 className="text-xs font-bold text-white truncate leading-none">
                    {pdfViewerState.docName}
                  </h3>
                </div>
              </div>
              
              <button
                onClick={() => {
                  setPdfViewerOpen(false);
                  setPdfViewerState(null);
                }}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white transition-colors border border-white/5 cursor-pointer"
                title="Close Viewer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            {/* Embed PDF Viewer */}
            <div className="flex-1 bg-zinc-900 overflow-hidden relative w-full">
              <iframe
                key={`${pdfViewerState.docId}-${pdfViewerState.pageNumber}`}
                src={`${API_BASE_URL}/api/documents/${pdfViewerState.docId}/file?token=${sessionToken}#page=${pdfViewerState.pageNumber}`}
                className="absolute inset-0 w-full h-full border-none"
                title={`PDF Viewer - ${pdfViewerState.docName}`}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
