package local.portion.meals;

import android.app.job.*;
import android.content.ComponentName;
import android.content.Context;
import java.util.concurrent.Future;

/** Android chooses the retry time after connectivity returns. */
public class SyncJob extends JobService {
    private static final int ID=8742;
    private Future<?> running;
    private JobParameters active;
    static void schedule(Context context,boolean newMeal) {
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if(newMeal || scheduler.getPendingJob(ID)==null) {
            JobInfo job=new JobInfo.Builder(ID,new ComponentName(context,SyncJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
                .setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build();
            scheduler.schedule(job);
        }
    }
    @Override public boolean onStartJob(JobParameters params) {
        active=params;
        running=PhoneLink.network.submit(()->{
            boolean retry=false;
            try(MealStore store=new MealStore(this)) {
                if(store.count()>0) PhoneLink.sync(store);
            } catch(Exception error) { retry=true; }
            final boolean again=retry;
            new android.os.Handler(getMainLooper()).post(()->{
                if(active==params) { active=null; jobFinished(params,again); }
            });
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) {
        active=null;
        if(running!=null) running.cancel(true);
        return true;
    }
}
