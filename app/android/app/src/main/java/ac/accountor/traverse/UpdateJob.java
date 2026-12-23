package ac.accountor.traverse;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Runs a few times a day, also while the app is closed. */
public class UpdateJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            try { Updater.background(getApplicationContext()); } finally { jobFinished(p, false); }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) { return false; }
}
