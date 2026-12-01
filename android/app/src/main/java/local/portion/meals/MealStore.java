package local.portion.meals;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.UUID;

/** Product snapshots, pairing and pending meals live in the app's private database. */
final class MealStore extends SQLiteOpenHelper {
    MealStore(Context context) { super(context, "portion.db", null, 1); }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE meals (id TEXT UNIQUE NOT NULL, payload TEXT NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        throw new IllegalStateException("Unsupported Portion database version.");
    }

    private String setting(String name, String fallback) {
        try (Cursor rows = getReadableDatabase().rawQuery("SELECT value FROM settings WHERE name=?", new String[]{name})) {
            return rows.moveToFirst() ? rows.getString(0) : fallback;
        }
    }
    JSONObject connection() throws JSONException { return new JSONObject(setting("connection","{}")); }
    JSONArray products() throws JSONException { return new JSONArray(setting("products","[]")); }
    int count() {
        try (Cursor rows = getReadableDatabase().rawQuery("SELECT count(*) FROM meals",null)) {
            rows.moveToFirst(); return rows.getInt(0);
        }
    }
    private void put(String key, String value) {
        getWritableDatabase().execSQL("INSERT OR REPLACE INTO settings(name,value) VALUES (?,?)",new Object[]{key,value});
    }
    void pair(JSONObject next) throws Exception {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            boolean same=next.getString("journalID").equals(connection().optString("journalID"));
            if(!same && count()>0) throw new IllegalStateException("Pair with the original computer to send your queued meals.");
            if(!same) put("products","[]");
            put("connection",next.toString());
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    void enqueue(String journalID,String name,String date,JSONArray items) throws Exception {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            if(!journalID.equals(connection().getString("journalID")))
                throw new IllegalStateException("The paired journal changed. Select the ingredients again.");
            String id=UUID.randomUUID().toString();
            JSONObject meal=new JSONObject().put("id",id).put("name",name).put("date",date).put("items",items);
            ContentValues row=new ContentValues();
            row.put("id",id); row.put("payload",meal.toString());
            db.insertOrThrow("meals",null,row);
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    JSONArray batch() throws JSONException {
        JSONArray meals=new JSONArray();
        try(Cursor rows=getReadableDatabase().rawQuery("SELECT payload FROM meals ORDER BY rowid LIMIT 20",null)) {
            while(rows.moveToNext()) meals.put(new JSONObject(rows.getString(0)));
        }
        return meals;
    }
    void acknowledge(JSONArray batch,JSONObject reply) throws JSONException {
        JSONArray ids=reply.getJSONArray("accepted");
        if(ids.length()!=batch.length()) throw new JSONException("Incomplete reply. Meals are still queued.");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            for(int i=0;i<ids.length();i++) {
                String id=batch.getJSONObject(i).getString("id");
                if(!id.equals(ids.getString(i))) throw new JSONException("The computer did not confirm these meals.");
                db.delete("meals","id=?",new String[]{id});
            }
            JSONArray foods=reply.getJSONArray("products");
            for(int i=0;i<foods.length();i++) {
                foods.getJSONObject(i).getString("id"); foods.getJSONObject(i).getString("name");
            }
            put("products",foods.toString());
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
}
