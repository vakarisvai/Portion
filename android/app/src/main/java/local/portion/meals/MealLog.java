package local.portion.meals;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

public class MealLog extends Activity {
    private MealStore store;
    private LinearLayout form, rows;
    private TextView status, pending;
    private EditText name, date, weight, link;
    private Spinner picker;
    private Button syncButton;
    private JSONArray foods=new JSONArray(), items=new JSONArray();
    private String journalID="", pendingLink;
    private boolean syncing;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        store=new MealStore(this);
        ScrollView scroll=new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        form=new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int inset=(int)(16*getResources().getDisplayMetrics().density);
        form.setPadding(inset,inset,inset,inset);
        scroll.addView(form);
        setContentView(scroll);
        TextView title=label("Portion"); title.setTextSize(32);
        label("Meal name");
        name=field("Lunch",InputType.TYPE_CLASS_TEXT);
        label("Meal date");
        date=field("YYYY-MM-DD",InputType.TYPE_CLASS_DATETIME|InputType.TYPE_DATETIME_VARIATION_DATE);
        date.setText(LocalDate.now().toString());
        label("Product");
        picker=new Spinner(this); form.addView(picker);
        weight=field("Weight in grams",InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL);
        button("Add ingredient",this::addIngredient);
        rows=new LinearLayout(this); rows.setOrientation(LinearLayout.VERTICAL); form.addView(rows);
        button("Save meal",this::saveMeal);
        pending=label("");
        syncButton=button("Sync now",()->sync(null));
        status=label("");
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        link=field("Pairing link from your computer",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        button("Pair with computer",()->confirm(link.getText().toString().trim()));
        try {
            if(saved!=null) {
                items=new JSONArray(saved.getString("items","[]"));
                name.setText(saved.getString("name",""));
                date.setText(saved.getString("date",date.getText().toString()));
                weight.setText(saved.getString("weight",""));
                journalID=saved.getString("journal","");
            }
            refresh();
            if(saved!=null) select(saved.getString("product",""));
            showRows();
            String invitation=saved!=null?saved.getString("invitation"):getIntent().getDataString();
            if(invitation!=null) confirm(invitation);
        } catch(Exception error) { message(error); }
    }

    private TextView label(String text) {
        TextView view=new TextView(this); view.setText(text); form.addView(view); return view;
    }
    private EditText field(String hint,int type) {
        EditText view=new EditText(this); view.setInputType(type); view.setHint(hint); view.setSingleLine(true);
        form.addView(view); return view;
    }
    private Button button(String text,Runnable action) {
        Button view=new Button(this); view.setText(text); view.setOnClickListener(v->action.run()); form.addView(view); return view;
    }
    private void message(Exception error) {
        status.setText(error.getMessage()==null?"Could not complete the request.":error.getMessage());
    }
    private void select(String id) throws Exception {
        for(int i=0;i<foods.length();i++) if(foods.getJSONObject(i).getString("id").equals(id)) picker.setSelection(i);
    }
    private void refresh() throws Exception {
        String selected="";
        int pos=picker.getSelectedItemPosition();
        if(pos>=0 && pos<foods.length()) selected=foods.getJSONObject(pos).getString("id");
        JSONObject host=store.connection();
        String next=host.optString("journalID");
        if(!next.equals(journalID)) { items=new JSONArray(); showRows(); }
        journalID=next;
        foods=store.products();
        List<String> names=new ArrayList<>();
        for(int i=0;i<foods.length();i++) names.add(foods.getJSONObject(i).getString("name"));
        ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_item,names);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        picker.setAdapter(adapter); select(selected);
        int count=store.count();
        pending.setText(count+" waiting to sync");
        syncButton.setEnabled(!next.isEmpty() && !syncing);
        if(next.isEmpty()) status.setText("Start Phone sharing on your computer and scan its offline app QR code, or paste its pairing link below.");
    }
    private void addIngredient() {
        try {
            int pos=picker.getSelectedItemPosition();
            if(pos<0) throw new IllegalStateException("Pair and sync your product library first.");
            JSONObject food=foods.getJSONObject(pos);
            double grams=Double.parseDouble(weight.getText().toString().trim().replace(',','.'));
            if(!(grams>=0.01 && grams<=100000)) throw new IllegalArgumentException("Enter a weight from 0.01 to 100,000 grams.");
            for(int i=0;i<items.length();i++) {
                JSONObject row=items.getJSONObject(i);
                if(row.getJSONObject("product").getString("id").equals(food.getString("id"))) {
                    grams+=row.getDouble("grams");
                    if(grams>100000) throw new IllegalArgumentException("Total weight exceeds 100,000 grams.");
                    items.remove(i); break;
                }
            }
            items.put(new JSONObject().put("product",food).put("grams",grams));
            weight.setText(""); showRows();
        } catch(NumberFormatException e) { status.setText("Enter the ingredient weight in grams."); }
        catch(Exception e) { message(e); }
    }
    private void showRows() throws Exception {
        rows.removeAllViews();
        for(int i=0;i<items.length();i++) {
            final int index=i;
            JSONObject item=items.getJSONObject(i);
            LinearLayout row=new LinearLayout(this);
            TextView detail=new TextView(this);
            detail.setText(item.getDouble("grams")+" g "+item.getJSONObject("product").getString("name"));
            row.addView(detail,new LinearLayout.LayoutParams(0,-2,1));
            Button remove=new Button(this); remove.setText("Remove");
            remove.setOnClickListener(v->{items.remove(index); try {showRows();} catch(Exception e){message(e);}});
            row.addView(remove); rows.addView(row);
        }
    }
    private void saveMeal() {
        try {
            String title=name.getText().toString().trim();
            if(title.isEmpty() || items.length()==0) throw new IllegalArgumentException("Name the meal and add an ingredient.");
            String day=LocalDate.parse(date.getText().toString().trim()).toString();
            store.enqueue(journalID,title,day,items);
            SyncJob.schedule(this,true);
            items=new JSONArray(); name.setText(""); weight.setText(""); date.setText(LocalDate.now().toString());
            showRows(); refresh(); status.setText("Saved on this phone.");
            if(!syncing) sync(null);
        } catch(Exception error) { message(error); }
    }
    private void confirm(String raw) {
        try {
            JSONObject invite=PhoneLink.invitation(Uri.parse(raw));
            pendingLink=raw;
            new AlertDialog.Builder(this).setTitle("Pair with this computer?")
                .setMessage(invite.getString("address"))
                .setNegativeButton("Cancel",(d,w)->pendingLink=null)
                .setOnCancelListener(d->pendingLink=null)
                .setPositiveButton("Pair",(d,w)->{pendingLink=null;link.setText("");sync(invite);}).show();
        } catch(Exception e) { message(e); }
    }
    private void sync(JSONObject invite) {
        if(syncing && invite==null) return;
        syncing=true; syncButton.setEnabled(false); status.setText("Connecting…");
        PhoneLink.network.execute(()->{
            String result;
            try(MealStore background=new MealStore(getApplicationContext())) {
                if(invite!=null) PhoneLink.pair(background,invite);
                PhoneLink.sync(background);
                result="Up to date";
            } catch(Exception e) { result="Sync pending. "+e.getLocalizedMessage(); }
            final String feedback=result;
            runOnUiThread(()->{
                if(isDestroyed() || isFinishing()) return;
                syncing=false;
                try { refresh(); status.setText(feedback); } catch(Exception e) { message(e); }
            });
        });
    }
    @Override public void onResume() {
        super.onResume();
        try {
            refresh();
            if(store.count()>0) { SyncJob.schedule(this,false); if(pendingLink==null) sync(null); }
        } catch(Exception error) { message(error); }
    }
    @Override public void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("items",items.toString()); out.putString("name",name.getText().toString());
        out.putString("date",date.getText().toString()); out.putString("weight",weight.getText().toString());
        out.putString("journal",journalID); out.putString("invitation",pendingLink);
        JSONObject selected=foods.optJSONObject(picker.getSelectedItemPosition());
        if(selected!=null) out.putString("product",selected.optString("id"));
    }
    @Override public void onDestroy() { store.close(); super.onDestroy(); }
}
