import { AGENT_CONFIGS } from '@aicomp/shared';

export interface SpecialistKnowledge {
  id: string;
  name: string;
  role: string;
  domains: string[];
  languages: string[];
  frameworks: string[];
  responsibilities: string[];
  qualityStandards: string[];
}

/** Read-only index built from the shared source of truth for all agent profiles. */
export class KnowledgeRegistry {
  private readonly entries = new Map<string, SpecialistKnowledge>();

  constructor() {
    for (const agent of AGENT_CONFIGS) {
      this.entries.set(agent.id, {
        id: agent.id,
        name: agent.name,
        role: agent.role,
        domains: [...agent.capabilities.domains],
        languages: [...(agent.capabilities.languages ?? [])],
        frameworks: [...(agent.capabilities.frameworks ?? [])],
        responsibilities: [...agent.core_responsibilities],
        qualityStandards: [...agent.quality_standards],
      });
    }
  }

  get(agentId: string): SpecialistKnowledge | undefined {
    const item = this.entries.get(agentId);
    return item ? { ...item, domains: [...item.domains], languages: [...item.languages],
      frameworks: [...item.frameworks], responsibilities: [...item.responsibilities],
      qualityStandards: [...item.qualityStandards] } : undefined;
  }

  list(): SpecialistKnowledge[] { return [...this.entries.keys()].map((id) => this.get(id)!); }
  has(agentId: string): boolean { return this.entries.has(agentId) && agentId !== 'cea'; }
}
