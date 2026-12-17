package ca.ridendine.chef;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public class EscPosPrinter {
    private static final String PREFS = "ridendine_chef_printer";
    private static final String KEY_ADDRESS = "bt_address";
    private static final String KEY_NAME = "bt_name";
    // Standard Bluetooth Serial Port Profile (SPP) UUID used by 80mm thermal printers
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    private final Context context;

    public EscPosPrinter(Context context) {
        this.context = context.getApplicationContext();
    }

    public String getSavedAddress() {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ADDRESS, null);
    }

    public String getSavedName() {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_NAME, null);
    }

    public void savePrinter(String name, String address) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_NAME, name)
                .putString(KEY_ADDRESS, address)
                .apply();
    }

    public String getStatusText() {
        String name = getSavedName();
        String addr = getSavedAddress();
        if (addr == null || addr.isEmpty()) {
            return "No Bluetooth printer selected (uses system print)";
        }
        return "Connected: " + (name != null ? name : "Thermal Printer") + " (" + addr + ")";
    }

    @SuppressLint("MissingPermission")
    public List<BluetoothDevice> getPairedDevices() {
        List<BluetoothDevice> list = new ArrayList<>();
        try {
            BluetoothAdapter adapter = getAdapter();
            if (adapter == null || !adapter.isEnabled()) return list;
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                list.addAll(bonded);
            }
        } catch (SecurityException ignored) {
            // Runtime BLUETOOTH_CONNECT permission not granted yet
        }
        return list;
    }

    private BluetoothAdapter getAdapter() {
        BluetoothManager mgr = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
        return mgr != null ? mgr.getAdapter() : null;
    }

    public boolean hasConfiguredPrinter() {
        String addr = getSavedAddress();
        return addr != null && !addr.isEmpty();
    }

    /**
     * Send plain-text kitchen ticket formatted with ESC/POS commands to the paired 80mm Bluetooth printer.
     * Runs synchronously on a background thread when invoked from JS bridge.
     */
    @SuppressLint("MissingPermission")
    public boolean printText(String ticketText) {
        String addr = getSavedAddress();
        if (addr == null || addr.isEmpty()) return false;

        BluetoothAdapter adapter = getAdapter();
        if (adapter == null || !adapter.isEnabled()) return false;

        BluetoothSocket socket = null;
        try {
            BluetoothDevice device = adapter.getRemoteDevice(addr);
            socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
            adapter.cancelDiscovery();
            socket.connect();

            OutputStream os = socket.getOutputStream();
            os.write(buildEscPosPayload(ticketText));
            os.flush();
            Thread.sleep(250);
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            if (socket != null) {
                try {
                    socket.close();
                } catch (Exception ignored) {}
            }
        }
    }

    private byte[] buildEscPosPayload(String text) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            // ESC @ (Initialize printer)
            out.write(new byte[]{0x1B, 0x40});
            String[] lines = text.split("\n");
            for (int i = 0; i < lines.length; i++) {
                String line = lines[i];
                if (i == 0) {
                    // Center + Bold + Double-Height & Width for ORDER #
                    out.write(new byte[]{0x1B, 0x61, 0x01});
                    out.write(new byte[]{0x1B, 0x45, 0x01});
                    out.write(new byte[]{0x1D, 0x21, 0x11});
                    out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                    // Reset size & bold, keep left align
                    out.write(new byte[]{0x1D, 0x21, 0x00});
                    out.write(new byte[]{0x1B, 0x45, 0x00});
                    out.write(new byte[]{0x1B, 0x61, 0x00});
                } else {
                    out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                }
            }
            // Feed 4 lines + partial paper cut (GS V 66 0)
            out.write(new byte[]{0x0A, 0x0A, 0x0A, 0x0A});
            out.write(new byte[]{0x1D, 0x56, 0x42, 0x00});
        } catch (Exception ignored) {}
        return out.toByteArray();
    }
}
