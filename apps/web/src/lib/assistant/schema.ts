import { z } from "zod";

/**
 * Zod contracts for the Admin Assistant.
 * Phase 1: docs ask. Phase 2: live tools + facts.
 * Phase 3: analyze mode + anomalies + deep-link actions.
 */

export const AssistantModeSchema = z.enum(["ask", "metrics", "analyze"]);
export type AssistantMode = z.infer<typeof AssistantModeSchema>;

export const AssistantFiltersSchema = z
  .object({
    workDate: z.string().optional(),
    shiftId: z.string().optional(),
    fromDate: z.string().optional(),
    toDate: z.string().optional(),
  })
  .partial();

export const ChatRequestSchema = z.object({
  mode: AssistantModeSchema.default("ask"),
  message: z.string().trim().min(1).max(2_000),
  conversationId: z.string().max(200).optional(),
  context: z
    .object({
      pathname: z.string().max(500).optional(),
      filters: AssistantFiltersSchema.optional(),
    })
    .optional(),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const CitationSchema = z.object({
  docPath: z.string().min(1),
  section: z.string().optional(),
});
export type Citation = z.infer<typeof CitationSchema>;

export const AnswerSectionSchema = z.object({
  heading: z.string().min(1).max(160),
  body: z.string().min(1),
});
export type AnswerSection = z.infer<typeof AnswerSectionSchema>;

export const ConfidenceSchema = z.enum(["high", "medium", "low"]);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const AnswerFactSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  unit: z.string().optional(),
  source: z.string(),
});
export type AnswerFact = z.infer<typeof AnswerFactSchema>;

export const AnomalySeveritySchema = z.enum(["critical", "warning", "info"]);

export const AnswerAnomalySchema = z.object({
  id: z.string(),
  severity: AnomalySeveritySchema,
  title: z.string(),
  detail: z.string(),
  relatedFactKeys: z.array(z.string()).default([]),
  href: z.string().optional(),
});
export type AnswerAnomaly = z.infer<typeof AnswerAnomalySchema>;

export const AnswerActionSchema = z.object({
  label: z.string().min(1),
  href: z.string().min(1),
});
export type AnswerAction = z.infer<typeof AnswerActionSchema>;

/**
 * Raw JSON the model may produce. Facts / anomalies / actions are NEVER taken
 * from the model — the server attaches them from tools and code rules.
 */
export const CandidateAnswerSchema = z.object({
  summary: z.string().min(1),
  sections: z.array(AnswerSectionSchema).max(12).default([]),
  citations: z.array(CitationSchema).max(20).default([]),
  caveats: z.array(z.string()).max(12).default([]),
  confidence: ConfidenceSchema.default("medium"),
});
export type CandidateAnswer = z.infer<typeof CandidateAnswerSchema>;

export const AssistantAnswerSchema = CandidateAnswerSchema.extend({
  status: z.literal("ok"),
  mode: AssistantModeSchema,
  generatedAt: z.string(),
  promptVersion: z.string(),
  evidenceRefs: z.array(CitationSchema),
  facts: z.array(AnswerFactSchema).default([]),
  toolsUsed: z.array(z.string()).default([]),
  anomalies: z.array(AnswerAnomalySchema).default([]),
  actions: z.array(AnswerActionSchema).default([]),
});
export type AssistantAnswer = z.infer<typeof AssistantAnswerSchema>;

export type AssistantRefusal = {
  status: "insufficient_evidence" | "assistant_offline" | "assistant_disabled" | "unsupported_metric";
  message: string;
};

export type AssistantResult = AssistantAnswer | AssistantRefusal;

export function isAssistantAnswer(result: AssistantResult): result is AssistantAnswer {
  return result.status === "ok";
}
