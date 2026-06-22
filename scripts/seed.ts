/**
 * Seed script: run with `bun run scripts/seed.ts`
 * Creates default settings, demo users, onboarding lists, and sample repos.
 * Idempotent (upserts).
 */
import { db } from '../src/lib/db'

async function main() {
  // Settings
  const settings = await db.settings.upsert({
    where: { id: 'singleton' },
    update: {},
    create: {
      id: 'singleton',
      bitbucketWorkspace: 'acme-corp',
      adminGroup: 'renovate-admins',
      operationsGroup: 'renovate-ops',
      renovateImage: 'renovate/renovate:39',
      renovateSchedule: '0 2 * * *',
      dryRunDefault: false,
      targetNamespace: 'renovate-jobs',
      serviceAccount: 'renovate-runner',
      gitPlatform: 'bitbucket',
    },
  })
  console.log('settings ok', settings.id)

  // Demo users
  const admin = await db.user.upsert({
    where: { username: 'demo-admin' },
    update: {},
    create: {
      username: 'demo-admin',
      displayName: 'Ada Admin',
      email: 'ada@acme-corp.example',
      role: 'ADMIN',
      provider: 'demo',
      groups: JSON.stringify(['renovate-admins', 'platform-eng']),
    },
  })
  const ops = await db.user.upsert({
    where: { username: 'demo-ops' },
    update: {},
    create: {
      username: 'demo-ops',
      displayName: 'Oscar Ops',
      email: 'oscar@acme-corp.example',
      role: 'OPERATIONS',
      provider: 'demo',
      groups: JSON.stringify(['renovate-ops']),
    },
  })
  const ro = await db.user.upsert({
    where: { username: 'demo-readonly' },
    update: {},
    create: {
      username: 'demo-readonly',
      displayName: 'Riley Reader',
      email: 'riley@acme-corp.example',
      role: 'READONLY',
      provider: 'demo',
      groups: JSON.stringify([]),
    },
  })
  // A mapped bitbucket user (no admin/ops group → readonly by default)
  await db.user.upsert({
    where: { username: 'bb-alice' },
    update: {},
    create: {
      username: 'bb-alice',
      displayName: 'Alice (Bitbucket)',
      email: 'alice@bitbucket.org',
      role: 'READONLY',
      provider: 'bitbucket',
      groups: JSON.stringify(['frontend-team']),
    },
  })
  console.log('users ok', admin.username, ops.username, ro.username)

  // Onboarding lists
  const frontendConfig = {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended', ':semanticCommits', 'group:linters'],
    npm: { enabled: true },
    lockFileMaintenance: { enabled: true, schedule: ['before 4am on Monday'] },
    packageRules: [
      { matchDepTypes: ['devDependencies'], groupName: 'devDependencies' },
      { matchPackagePatterns: ['^eslint', '^prettier'], groupName: 'linters' },
    ],
  }
  const backendConfig = {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended', ':semanticCommits'],
    pip: { enabled: true },
    python: { enabled: true },
    packageRules: [
      { matchManagers: ['pip_setup', 'pipenv', 'poetry'], groupName: 'python deps' },
    ],
  }
  const librariesConfig = {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended', ':semanticCommits', ':semanticCommitTypeAll(chore)'],
    npm: { enabled: true },
    publishMode: 'true',
    packageRules: [
      { matchDepTypes: ['dependencies'], semanticCommitType: 'fix' },
      { matchDepTypes: ['devDependencies'], semanticCommitType: 'chore' },
    ],
  }
  const minimalConfig = {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended'],
  }

  const lists = [
    {
      name: 'Frontend Applications',
      slug: 'frontend-apps',
      description: 'React/Vue/Angular apps. Grouped linter updates + lockfile maintenance.',
      color: 'emerald',
      renovateConfig: frontendConfig,
      prTitle: 'Configure Renovate for {{repositoryName}}',
      prBody: 'This PR configures [Renovate](https://docs.renovatebot.com/) for this frontend app with grouped linting updates and weekly lockfile maintenance.\n\n- Extends `config:recommended`\n- Groups ESLint/Prettier updates\n- Enables lockfile maintenance (weekly)\n\nMerge this PR to start receiving dependency updates.',
      commitMessage: 'chore: configure Renovate for frontend app',
      isDefault: true,
    },
    {
      name: 'Backend Services (Python)',
      slug: 'backend-python',
      description: 'Python services using pip / poetry / pipenv.',
      color: 'amber',
      renovateConfig: backendConfig,
      prTitle: 'Configure Renovate for {{repositoryName}}',
      prBody: 'This PR configures Renovate for this Python backend service.\n\n- Enables pip + poetry managers\n- Groups all Python dependency updates\n- Semantic commits enabled\n\nMerge to start receiving updates.',
      commitMessage: 'chore: configure Renovate for Python service',
      isDefault: false,
    },
    {
      name: 'Shared Libraries',
      slug: 'libraries',
      description: 'Published libraries — stricter commit conventions, publish mode.',
      color: 'violet',
      renovateConfig: librariesConfig,
      prTitle: 'Configure Renovate for library {{repositoryName}}',
      prBody: 'This PR configures Renovate for this shared library.\n\n- `publishMode: true`\n- `fix:` commits for runtime deps, `chore:` for dev deps\n- Semantic commit types enforced\n\nMerge to begin receiving updates.',
      commitMessage: 'chore: configure Renovate for shared library',
      isDefault: false,
    },
    {
      name: 'Minimal',
      slug: 'minimal',
      description: 'Just the recommended preset — nothing extra.',
      color: 'slate',
      renovateConfig: minimalConfig,
      prTitle: 'Configure Renovate',
      prBody: 'Merge this PR to enable Renovate with the recommended configuration.',
      commitMessage: 'chore: configure Renovate',
      isDefault: false,
    },
  ]

  const listIds: Record<string, string> = {}
  for (const l of lists) {
    const created = await db.onboardingList.upsert({
      where: { slug: l.slug },
      update: {
        description: l.description,
        color: l.color,
        renovateConfig: JSON.stringify(l.renovateConfig),
        prTitle: l.prTitle,
        prBody: l.prBody,
        commitMessage: l.commitMessage,
      },
      create: {
        name: l.name,
        slug: l.slug,
        description: l.description,
        color: l.color,
        renovateConfig: JSON.stringify(l.renovateConfig),
        prTitle: l.prTitle,
        prBody: l.prBody,
        commitMessage: l.commitMessage,
        isDefault: l.isDefault,
      },
    })
    listIds[l.slug] = created.id
  }
  // Ensure exactly one default
  const defaultLists = await db.onboardingList.findMany({ where: { isDefault: true } })
  if (defaultLists.length > 1) {
    for (const d of defaultLists.slice(1)) {
      await db.onboardingList.update({ where: { id: d.id }, data: { isDefault: false } })
    }
  }
  console.log('onboarding lists ok', Object.keys(listIds).length)

  // Sample repositories
  const repos = [
    { fullName: 'acme-corp/web-portal', project: 'acme-corp', baseBranch: 'main', listSlug: 'frontend-apps' },
    { fullName: 'acme-corp/marketing-site', project: 'acme-corp', baseBranch: 'main', listSlug: 'frontend-apps' },
    { fullName: 'acme-corp/payments-api', project: 'acme-corp', baseBranch: 'main', listSlug: 'backend-python' },
    { fullName: 'acme-corp/notifications-service', project: 'acme-corp', baseBranch: 'develop', listSlug: 'backend-python' },
    { fullName: 'acme-corp/design-system', project: 'acme-corp', baseBranch: 'main', listSlug: 'libraries' },
    { fullName: 'acme-corp/ui-utils', project: 'acme-corp', baseBranch: 'main', listSlug: 'libraries' },
    { fullName: 'acme-corp/legacy-batch', project: 'acme-corp', baseBranch: 'master', listSlug: 'minimal', active: false },
  ]
  for (const r of repos) {
    await db.repository.upsert({
      where: { fullName: r.fullName },
      update: {},
      create: {
        fullName: r.fullName,
        project: r.project,
        provider: 'bitbucket',
        baseBranch: r.baseBranch,
        active: r.active !== false,
        onboardingListId: listIds[r.listSlug],
        addedById: admin.id,
      },
    })
  }
  console.log('repos ok', repos.length)

  console.log('seed complete')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })
