const query = `
  query Profile($login: String!, $from: DateTime!, $to: DateTime!, $cursor: String, $calendar: Boolean!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) @include(if: $calendar) {
        restrictedContributionsCount
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
        commits: commitContributionsByRepository(maxRepositories: 100) { repository { visibility } }
        issues: issueContributionsByRepository(maxRepositories: 100) { repository { visibility } }
        pulls: pullRequestContributionsByRepository(maxRepositories: 100) { repository { visibility } }
        reviews: pullRequestReviewContributionsByRepository(maxRepositories: 100) { repository { visibility } }
      }
      repositories(first: 100, after: $cursor, ownerAffiliations: [OWNER], privacy: PUBLIC) {
        pageInfo { hasNextPage endCursor }
        nodes {
          isFork
          languages(first: 100, orderBy: {field: SIZE, direction: DESC}) {
            pageInfo { hasNextPage }
            edges { size node { name } }
          }
        }
      }
    }
  }
`;

export async function getProfileData(login, token) {
  if (!login || !token) throw new Error('GitHub login and token are required');

  const date = new Date().toISOString().slice(0, 10);
  const start = new Date(`${date}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 364);
  const startDate = start.toISOString().slice(0, 10);
  const from = `${startDate}T00:00:00Z`;
  const to = `${date}T23:59:59Z`;
  const days = new Map();
  const languageBytes = new Map();
  let cursor = null;
  let repoCount = 0;

  do {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'github-profile-analytics',
      },
      body: JSON.stringify({ query, variables: { login, from, to, cursor, calendar: cursor === null } }),
    });
    if (!response.ok) throw new Error(`GitHub GraphQL HTTP ${response.status}`);
    const result = await response.json();
    if (result.errors?.length) throw new Error(`GitHub GraphQL: ${result.errors.map(e => e.message).join('; ')}`);
    const user = result.data?.user;
    if (!user?.repositories) throw new Error('GitHub user or repositories unavailable');

    if (cursor === null) {
      const collection = user.contributionsCollection;
      if (!collection?.contributionCalendar?.weeks) throw new Error('GitHub contribution calendar unavailable');
      if (collection.restrictedContributionsCount > 0) throw new Error('Calendar contains restricted contributions');
      for (const groups of [collection.commits, collection.issues, collection.pulls, collection.reviews]) {
        if (groups.length >= 100 || groups.some(group => group.repository.visibility !== 'PUBLIC')) {
          throw new Error('Calendar may contain non-public contributions');
        }
      }
      for (const week of collection.contributionCalendar.weeks) {
        for (const day of week.contributionDays) {
          if (day.date >= startDate && day.date <= date) days.set(day.date, day.contributionCount);
        }
      }
    }

    repoCount += user.repositories.nodes.length;
    for (const repo of user.repositories.nodes) {
      if (repo.isFork) continue;
      if (repo.languages.pageInfo.hasNextPage) throw new Error('Repository language list exceeds 100 entries');
      for (const edge of repo.languages.edges) {
        languageBytes.set(edge.node.name, (languageBytes.get(edge.node.name) ?? 0) + edge.size);
      }
    }
    const page = user.repositories.pageInfo;
    if (page.hasNextPage && (!page.endCursor || page.endCursor === cursor)) {
      throw new Error('GitHub repository pagination did not advance');
    }
    cursor = page.hasNextPage ? page.endCursor : null;
  } while (cursor !== null);

  if (!days.size) throw new Error('GitHub contribution calendar is empty');
  let total = 0, activeDays = 0, longestStreak = 0, streak = 0;
  const weekdays = Array(7).fill(0);
  for (const [day, count] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    total += count;
    if (count > 0) {
      activeDays++;
      streak++;
      longestStreak = Math.max(longestStreak, streak);
    } else {
      streak = 0;
    }
    weekdays[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7] += count;
  }
  const languages = [...languageBytes].map(([name, bytes]) => ({ name, bytes }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  return { total, activeDays, longestStreak, weekdays, repoCount, languages };
}
