import { scheduler } from '@devvit/web/server';

export interface JobInfo {
  id: string;
  name: string;
  cron?: string;
}

/** Seam over Devvit's scheduler so job reconciliation can be tested in memory (ADR-0006). */
export interface JobScheduler {
  list(): Promise<JobInfo[]>;
  cancel(id: string): Promise<void>;
}

/** Live adapter over the Devvit scheduler client. */
export function createJobScheduler(): JobScheduler {
  return {
    async list() {
      const jobs = await scheduler.listJobs();
      return jobs.map((job) =>
        'cron' in job && job.cron !== undefined
          ? { id: job.id, name: job.name, cron: job.cron }
          : { id: job.id, name: job.name },
      );
    },
    async cancel(id) {
      if (id.trim() === '') throw new Error('job id must not be empty');
      await scheduler.cancelJob(id);
    },
  };
}
