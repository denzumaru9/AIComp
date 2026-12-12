package com.aicomp.app;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public final class AgentDirectory {
    public static final class Agent {
        public final String id;
        public final String icon;
        public final String name;
        public final String role;

        private Agent(String id, String icon, String name, String role) {
            this.id = id;
            this.icon = icon;
            this.name = name;
            this.role = role;
        }
    }

    private static final List<Agent> AGENTS = Collections.unmodifiableList(Arrays.asList(
            new Agent("cea", "👔", "Chief Executive Agent", "Orchestrator"),
            new Agent("github-repos-owner", "🔄", "GitHub Repos Owner", "Repository Owner & Maintainer"),
            new Agent("backend-engineer", "⚙️", "Backend Engineer", "Senior Backend Engineer"),
            new Agent("frontend-engineer", "🎨", "Frontend Engineer", "Senior Frontend Engineer"),
            new Agent("app-developer", "📱", "App Developer", "Senior Mobile App Developer"),
            new Agent("product-manager", "📋", "Product Manager", "Senior Product Manager"),
            new Agent("ux-designer", "🎯", "UX Designer", "Senior UX Designer"),
            new Agent("qa-tester", "🧪", "QA Tester", "Senior QA Engineer"),
            new Agent("automation-qa-tester", "🤖", "Automation QA Tester", "Senior QA Automation Engineer"),
            new Agent("load-tester", "📊", "Load Tester", "Performance Test Engineer"),
            new Agent("sre-engineer", "🔧", "SRE Engineer", "Site Reliability Engineer"),
            new Agent("infra-engineer", "☁️", "Infra Engineer", "Infrastructure Engineer"),
            new Agent("dba-engineer", "🗄️", "DBA Engineer", "Database Administrator"),
            new Agent("platform-engineer", "🏗️", "Platform Engineer", "Platform Engineer"),
            new Agent("devops-engineer", "🚀", "DevOps Engineer", "DevOps Engineer"),
            new Agent("noc-engineer", "📡", "NOC Engineer", "NOC Engineer"),
            new Agent("operations-engineer", "⚡", "Operations Engineer", "Operations Engineer"),
            new Agent("projects-manager", "📁", "Projects Manager", "Technical Program Manager"),
            new Agent("security-engineer", "🔒", "Security Engineer", "Security Engineer"),
            new Agent("code-review-engineer", "👁️", "Code Review Engineer", "Code Review Specialist"),
            new Agent("technical-architect", "🏛️", "Technical Architect", "Solutions Architect")
    ));

    private AgentDirectory() {}

    public static List<Agent> all() {
        return AGENTS;
    }

    public static Agent at(int index) {
        return AGENTS.get(index);
    }

    public static Agent find(String id) {
        for (Agent agent : AGENTS) {
            if (agent.id.equals(id)) {
                return agent;
            }
        }
        return null;
    }
}
