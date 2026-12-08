/** Public source repository for this site (licenses, contribution guide, issues). */
export const REPOSITORY_URL = 'https://github.com/cloudn9nexx/DungeonCrawlExperience';

export function repositoryFileUrl(path: string): string {
  // Paths are relative to the web/ folder of the repository.
  return `${REPOSITORY_URL}/blob/main/web/${path}`;
}
