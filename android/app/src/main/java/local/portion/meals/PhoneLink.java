package local.portion.meals;

import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class PhoneLink {
    // Pairing, uploads and acknowledgments share one execution order, even when
    // a background job and a foreground button run at the same time.
    static final ExecutorService network=Executors.newSingleThreadExecutor();

    static JSONObject invitation(Uri link) throws Exception {
        if(link==null || !"portionjournal".equals(link.getScheme()) || !"pair".equals(link.getAuthority()))
            throw new IOException("Scan the offline phone app code shown on the computer.");
        String address=link.getQueryParameter("address"), pin=link.getQueryParameter("pin"), code=link.getQueryParameter("code");
        if(address==null || !address.matches("https://[0-9.]+:8742") || pin==null || !pin.matches("[A-Fa-f0-9]{64}") || code==null || !code.matches("[0-9]{8}"))
            throw new IOException("Invalid pairing link.");
        String[] parts=new URL(address).getHost().split("\\.",-1);
        if(parts.length!=4) throw new IOException("Invalid address.");
        int[] ip=new int[4];
        for(int i=0;i<4;i++) {
            if(!parts[i].matches("0|[1-9][0-9]{0,2}")) throw new IOException("Invalid address.");
            ip[i]=Integer.parseInt(parts[i]);
            if(ip[i]>255) throw new IOException("Invalid address.");
        }
        if(!(ip[0]==10 || ip[0]==172 && ip[1]>=16 && ip[1]<=31 || ip[0]==192 && ip[1]==168))
            throw new IOException("Pair with a computer on your private network.");
        return new JSONObject().put("address",address).put("pin",pin).put("code",code);
    }

    private static X509TrustManager trust(String pin) {
        byte[] expected=new byte[32];
        for(int i=0;i<32;i++) expected[i]=(byte)Integer.parseInt(pin.substring(i*2,i*2+2),16);
        return new X509TrustManager() {
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            public void checkClientTrusted(X509Certificate[] c,String a) throws CertificateException { throw new CertificateException(); }
            public void checkServerTrusted(X509Certificate[] chain,String auth) throws CertificateException {
                if(chain==null || chain.length==0) throw new CertificateException("Missing certificate.");
                try {
                    byte[] digest=MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    if(!MessageDigest.isEqual(expected,digest)) throw new CertificateException("The computer certificate changed. Pair again.");
                } catch(java.security.NoSuchAlgorithmException e) { throw new CertificateException(e); }
            }
        };
    }

    private static JSONObject post(JSONObject host,String path,JSONObject body) throws Exception {
        String address=host.getString("address");
        HttpsURLConnection http=(HttpsURLConnection)new URL(address+path).openConnection(java.net.Proxy.NO_PROXY);
        try {
            SSLContext tls=SSLContext.getInstance("TLS");
            tls.init(null,new TrustManager[]{trust(host.getString("pin"))},null);
            http.setSSLSocketFactory(tls.getSocketFactory());
            http.setInstanceFollowRedirects(false);
            http.setConnectTimeout(8000); http.setReadTimeout(20000);
            http.setRequestMethod("POST"); http.setDoOutput(true);
            http.setRequestProperty("Content-Type","application/json");
            http.setRequestProperty("Origin",address);
            if(host.has("token")) http.setRequestProperty("Authorization","Bearer "+host.getString("token"));
            byte[] data=body.toString().getBytes(StandardCharsets.UTF_8);
            http.setFixedLengthStreamingMode(data.length);
            try(OutputStream out=http.getOutputStream()) { out.write(data); }
            int status=http.getResponseCode();
            try(InputStream in=status==200?http.getInputStream():http.getErrorStream()) {
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                byte[] buffer=new byte[8192];
                int n;
                while(in!=null && (n=in.read(buffer))!=-1) bytes.write(buffer,0,n);
                JSONObject reply=bytes.size()==0?new JSONObject():new JSONObject(bytes.toString("UTF-8"));
                if(status!=200) throw new IOException(reply.optString("error","Request failed ("+status+")."));
                return reply;
            }
        } finally { http.disconnect(); }
    }

    static void pair(MealStore store,JSONObject invite) throws Exception {
        JSONObject reply=post(invite,"/android/pair",new JSONObject().put("code",invite.getString("code")));
        store.pair(new JSONObject().put("address",invite.getString("address")).put("pin",invite.getString("pin"))
            .put("journalID",reply.getString("journalID")).put("token",reply.getString("token")));
    }
    static void sync(MealStore store) throws Exception {
        JSONObject host=store.connection();
        if(!host.has("token")) throw new IOException("Pair with your computer first.");
        do {
            if(Thread.currentThread().isInterrupted()) throw new IOException("Sync paused.");
            JSONArray batch=store.batch();
            JSONObject response=post(host,"/android/sync",new JSONObject().put("meals",batch));
            store.acknowledge(batch,response.getJSONObject("value"));
        } while(store.count()>0);
    }
}
