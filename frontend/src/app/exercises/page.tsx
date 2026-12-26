"use client";

import { useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  GraduationCap,
  Loader2,
  CheckCircle,
  XCircle,
  ArrowLeft,
  ImagePlus,
  X,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import { SUBJECTS, ALL_GRADE_LEVELS } from "@/lib/utils";
import { LYCEE_SERIES } from "@/lib/curriculum";
import { compressImageFile } from "@/lib/imageCompress";
import { mdSanitizeSchema, normalizeMathContent, useFitKatexDisplays } from "@/lib/markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import toast from "react-hot-toast";
import Link from "next/link";

interface GeneratedExercise {
  question: string;
  answer: string;
  explanation: string;
  options?: string[];
}

interface CorrectionResult {
  score: number;
  feedback: string;
  positives: string[];
  errors: string[];
  correction: string;
  tips: string[];
}

export default function ExercisesPage() {
  const { status } = useSession();
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [gradeLevel, setGradeLevel] = useState("");
  const [serie, setSerie] = useState("");
  const [difficulty, setDifficulty] = useState("MEDIUM");
  const [exerciseType, setExerciseType] = useState("OPEN");
  const [topic, setTopic] = useState("");
  const [exercises, setExercises] = useState<GeneratedExercise[]>([]);
  const [generating, setGenerating] = useState(false);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  // Alternative à la réponse tapée : une photo du travail manuscrit de
  // l'élève (voir compressImageFile) — l'un ou l'autre suffit pour corriger,
  // voir handleCorrect. Non exclusif : les deux peuvent coexister (ex. une
  // légende tapée + une photo), le backend accepte les deux (voir
  // studentAnswerImage, chat-service/src/index.js).
  const [answerImages, setAnswerImages] = useState<Record<number, string>>({});
  const [compressingIndex, setCompressingIndex] = useState<number | null>(null);
  const [corrections, setCorrections] = useState<
    Record<number, CorrectionResult>
  >({});
  const [correcting, setCorrecting] = useState<number | null>(null);
  const [showAnswers, setShowAnswers] = useState<Record<number, boolean>>({});
  const pageRef = useRef<HTMLDivElement>(null);
  // Voir ChatMessage.tsx / lib/markdown.ts : mêmes formules, même correctif.
  // Dépend aussi de showAnswers/corrections (pas seulement exercises) : ces
  // sections sont rendues conditionnellement, donc de nouveaux blocs KaTeX
  // apparaissent dans le DOM à chaque révélation, sans changement d'exercises.
  useFitKatexDisplays(pageRef, [exercises, showAnswers, corrections]);

  if (status === "unauthenticated") {
    router.push("/login");
    return null;
  }

  const handleGenerate = async () => {
    if (!subject || !gradeLevel) {
      toast.error("Sélectionne une matière et un niveau");
      return;
    }

    setGenerating(true);
    setExercises([]);
    setAnswers({});
    setAnswerImages({});
    setCorrections({});
    setShowAnswers({});

    try {
      const res = await fetch("/api/exercises/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          gradeLevel,
          serie,
          difficulty,
          type: exerciseType,
          topic,
          count: 3,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setExercises(data.exercises ?? []);
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Erreur de génération");
      }
    } catch {
      toast.error("Erreur de communication");
    } finally {
      setGenerating(false);
    }
  };

  const handleCorrect = async (index: number) => {
    const exercise = exercises[index];
    const answer = answers[index];
    const answerImage = answerImages[index];
    if (!answer?.trim() && !answerImage) {
      toast.error("Écris ta réponse ou joins une photo avant de corriger");
      return;
    }

    setCorrecting(index);

    try {
      const res = await fetch("/api/exercises/correct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: exercise.question,
          studentAnswer: answer,
          studentAnswerImage: answerImage,
          correctAnswer: exercise.answer,
          subject,
          gradeLevel,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setCorrections((prev) => ({ ...prev, [index]: data }));
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Erreur de correction");
      }
    } catch {
      toast.error("Erreur de correction");
    } finally {
      setCorrecting(null);
    }
  };

  const handleAnswerImageChange = async (
    index: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setCompressingIndex(index);
    try {
      const dataUrl = await compressImageFile(file);
      setAnswerImages((prev) => ({ ...prev, [index]: dataUrl }));
    } catch {
      toast.error("Impossible de lire cette photo, réessaie");
    } finally {
      setCompressingIndex(null);
    }
  };

  return (
    <div ref={pageRef} className="min-h-screen bg-[var(--color-background)]">
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-8">
          <Link href="/chat">
            <Button variant="ghost" size="icon">
              <ArrowLeft size={18} />
            </Button>
          </Link>
          <GraduationCap size={28} className="text-[var(--color-primary)]" />
          <h1 className="text-2xl font-bold">Exercices</h1>
        </div>

        {/* Generation form */}
        <div className="p-6 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] mb-8">
          <h2 className="font-semibold mb-4">Générer des exercices</h2>
          <div className="grid sm:grid-cols-2 gap-4 mb-4">
            <Select
              label="Matière"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              options={SUBJECTS.map((s) => ({
                value: s.value,
                label: `${s.icon} ${s.label}`,
              }))}
              placeholder="Choisis une matière"
            />
            <Select
              label="Niveau"
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              options={ALL_GRADE_LEVELS.map((l) => ({
                value: l.value,
                label: l.label,
              }))}
              placeholder="Choisis un niveau"
            />
            {["2NDE", "1ERE", "TLE"].includes(gradeLevel) && (
              <Select
                label="Série (BAC)"
                value={serie}
                onChange={(e) => setSerie(e.target.value)}
                options={LYCEE_SERIES.map((s) => ({
                  value: s.value,
                  label: s.label,
                }))}
                placeholder="Choisis une série"
              />
            )}
            <Select
              label="Difficulté"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              options={[
                { value: "EASY", label: "Facile" },
                { value: "MEDIUM", label: "Moyen" },
                { value: "HARD", label: "Difficile" },
              ]}
            />
            <Select
              label="Type"
              value={exerciseType}
              onChange={(e) => setExerciseType(e.target.value)}
              options={[
                { value: "OPEN", label: "Question ouverte" },
                { value: "QCM", label: "QCM" },
                { value: "TRUE_FALSE", label: "Vrai/Faux" },
                { value: "FILL_BLANK", label: "Texte à trou" },
              ]}
            />
          </div>
          <div className="mb-4">
            <label className="block text-sm font-medium mb-1.5">
              Sujet spécifique (optionnel)
            </label>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Ex: Les fractions, Le théorème de Pythagore..."
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-foreground)] placeholder:text-[var(--color-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] text-sm"
            />
          </div>
          <Button
            onClick={handleGenerate}
            disabled={generating}
            className="gap-2"
          >
            {generating ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Génération...
              </>
            ) : (
              "Générer les exercices"
            )}
          </Button>
        </div>

        {/* Exercises */}
        {exercises.map((exercise, i) => (
          <div
            key={i}
            className="p-6 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] mb-4"
          >
            <div className="flex items-center gap-2 mb-3">
              <span className="w-7 h-7 rounded-full bg-[var(--color-primary)] text-white flex items-center justify-center text-sm font-bold">
                {i + 1}
              </span>
              <h3 className="font-semibold">Exercice {i + 1}</h3>
            </div>

            <div className="prose-chat text-sm mb-4">
              <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, [rehypeSanitize, mdSanitizeSchema], rehypeKatex]}>
                {normalizeMathContent(exercise.question)}
              </ReactMarkdown>
            </div>

            {exercise.options && exercise.options.length > 0 && (
              <div className="space-y-2 mb-4">
                {exercise.options.map((opt, j) => (
                  <label
                    key={j}
                    className="flex items-center gap-2 p-2 rounded-[var(--radius-md)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)] cursor-pointer text-sm"
                  >
                    <input
                      type="radio"
                      name={`exercise-${i}`}
                      value={opt}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [i]: e.target.value,
                        }))
                      }
                    />
                    <div className="prose-chat min-w-0 flex-1 text-sm [&>p]:mb-0">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm, remarkMath]}
                        rehypePlugins={[
                          rehypeRaw,
                          [rehypeSanitize, mdSanitizeSchema],
                          rehypeKatex,
                        ]}
                      >
                        {normalizeMathContent(opt)}
                      </ReactMarkdown>
                    </div>
                  </label>
                ))}
              </div>
            )}

            {(!exercise.options || exercise.options.length === 0) && (
              <div className="mb-4">
                <textarea
                  value={answers[i] ?? ""}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [i]: e.target.value }))
                  }
                  placeholder="Écris ta réponse ici, ou joins une photo de ton travail manuscrit..."
                  rows={3}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-foreground)] placeholder:text-[var(--color-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] text-sm resize-none"
                />
                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    id={`answer-photo-${i}`}
                    onChange={(e) => handleAnswerImageChange(i, e)}
                  />
                  <label
                    htmlFor={`answer-photo-${i}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-muted)] hover:text-[var(--color-foreground)] cursor-pointer px-2 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]"
                  >
                    {compressingIndex === i ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <ImagePlus size={14} />
                    )}
                    Joindre une photo
                  </label>
                  {answerImages[i] && (
                    <div className="inline-flex items-center gap-1.5 p-1 pr-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (data URL) */}
                      <img
                        src={answerImages[i]}
                        alt="Photo de la réponse"
                        className="h-8 w-8 object-cover rounded-[var(--radius-sm)]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAnswerImages((prev) => {
                            const next = { ...prev };
                            delete next[i];
                            return next;
                          })
                        }
                        className="text-[var(--color-muted)] hover:text-[var(--color-foreground)]"
                        title="Retirer la photo"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <Button
                onClick={() => handleCorrect(i)}
                disabled={correcting === i}
                size="sm"
                className="gap-1"
              >
                {correcting === i ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    Correction...
                  </>
                ) : (
                  "Corriger"
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setShowAnswers((prev) => ({ ...prev, [i]: !prev[i] }))
                }
              >
                {showAnswers[i] ? "Masquer la réponse" : "Voir la réponse"}
              </Button>
            </div>

            {showAnswers[i] && (
              <div className="mt-3 p-3 rounded-[var(--radius-md)] bg-[var(--color-primary-subtle)] border border-[var(--color-primary)]/20 text-sm">
                <p className="font-medium text-[var(--color-primary)] mb-1">
                  Réponse :
                </p>
                <div className="prose-chat text-sm">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, [rehypeSanitize, mdSanitizeSchema], rehypeKatex]}>
                    {normalizeMathContent(exercise.answer)}
                  </ReactMarkdown>
                </div>
                {exercise.explanation && (
                  <>
                    <p className="font-medium text-[var(--color-primary)] mt-2 mb-1">
                      Explication :
                    </p>
                    <div className="prose-chat text-sm">
                      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, [rehypeSanitize, mdSanitizeSchema], rehypeKatex]}>
                        {normalizeMathContent(exercise.explanation)}
                      </ReactMarkdown>
                    </div>
                  </>
                )}
              </div>
            )}

            {corrections[i] && (
              <div className="mt-3 p-4 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-background)]">
                <div className="flex items-center gap-2 mb-3">
                  {corrections[i].score >= 10 ? (
                    <CheckCircle
                      size={20}
                      className="text-[var(--color-success)]"
                    />
                  ) : (
                    <XCircle size={20} className="text-[var(--color-danger)]" />
                  )}
                  <span className="font-bold text-lg">
                    {corrections[i].score}/20
                  </span>
                </div>
                <div className="prose-chat text-sm mb-2">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, [rehypeSanitize, mdSanitizeSchema], rehypeKatex]}>
                    {normalizeMathContent(corrections[i].feedback)}
                  </ReactMarkdown>
                </div>
                {corrections[i].positives?.length > 0 && (
                  <div className="mb-2">
                    <p className="text-xs font-medium text-[var(--color-success)] mb-1">
                      Points positifs :
                    </p>
                    <ul className="text-xs space-y-0.5">
                      {corrections[i].positives.map((p, j) => (
                        <li key={j} className="flex gap-1">
                          <span>+</span>
                          <span className="prose-chat">
                            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, [rehypeSanitize, mdSanitizeSchema], rehypeKatex]} components={{ p: "span" }}>
                              {normalizeMathContent(p)}
                            </ReactMarkdown>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {corrections[i].errors?.length > 0 && (
                  <div className="mb-2">
                    <p className="text-xs font-medium text-[var(--color-danger)] mb-1">
                      Erreurs :
                    </p>
                    <ul className="text-xs space-y-0.5">
                      {corrections[i].errors.map((e, j) => (
                        <li key={j} className="flex gap-1">
                          <span>-</span>
                          <span className="prose-chat">
                            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, [rehypeSanitize, mdSanitizeSchema], rehypeKatex]} components={{ p: "span" }}>
                              {normalizeMathContent(e)}
                            </ReactMarkdown>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {corrections[i].tips?.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-[var(--color-muted)] mb-1">
                      Conseils :
                    </p>
                    <ul className="text-xs space-y-0.5">
                      {corrections[i].tips.map((t, j) => (
                        <li key={j} className="flex gap-1">
                          <span>💡</span>
                          <span className="prose-chat">
                            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeRaw, [rehypeSanitize, mdSanitizeSchema], rehypeKatex]} components={{ p: "span" }}>
                              {normalizeMathContent(t)}
                            </ReactMarkdown>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
