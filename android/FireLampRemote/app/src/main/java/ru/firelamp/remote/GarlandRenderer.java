package ru.firelamp.remote;

/** Stateless RGB renderer. Each window samples a horizontal slice of one scene. */
final class GarlandRenderer {
    private GarlandRenderer() {}

    static byte[] frame(int width, int height, int panels, int index, int mode,
                        int level, long ms, String text, boolean snake) {
        if (width < 1 || height < 1 || (long) width * height > 480 ||
                panels < 1 || panels > 4 || index < 0 || index >= panels ||
                mode < 0 || mode > 3 || level < 1 || level > 100 || ms < 0)
            throw new IllegalArgumentException("Проверьте параметры гирлянды");
        int total = width * panels;
        Caption caption = height < 5 || text == null || text.isEmpty()
                ? null : new Caption(total, height, text, ms);
        byte[] rgb = new byte[width * height * 3];
        double seconds = ms / 1000.0;
        for (int y = 0; y < height; ++y) {
            for (int col = 0; col < width; ++col) {
                int x = width * index + col;
                int color;
                switch (mode) {
                    case 0: color = aurora(x, y, height, seconds); break;
                    case 1: color = bulbs(x, y, height, seconds); break;
                    case 2: color = snow(x, y, height, seconds); break;
                    default: color = rainbow(x, y, height, seconds);
                }
                if (caption != null) color = caption.overlay(color, x, y);
                int dest = snake && (y & 1) != 0 ? width-1-col : col;
                int offset = (y * width + dest) * 3;
                for (int shift = 16; shift >= 0; shift -= 8) {
                    rgb[offset++] = (byte) ((((color >>> shift) & 255) * level + 50) / 100);
                }
            }
        }
        return rgb;
    }

    private static int rgb(double r, double g, double b) {
        return (channel(r) << 16) | (channel(g) << 8) | channel(b);
    }
    private static int channel(double value) {
        return (int) Math.min(255, Math.max(0, value + .5));
    }
    private static double square(double x) { return x*x; }

    // A fixed seed per position keeps the stars, bulbs and snow stable between frames.
    private static double noise(int x, int y) {
        int n = 0x1f1f1f1f * x + 0x59739907 * y;
        n = (n ^ n >>> 16) * 0x45d9f3b;
        n = (n ^ n >>> 16) * 0x45d9f3b;
        return ((n ^ n >>> 16) & 65535) / 65536.0;
    }

    private static int aurora(int x, int y, int h, double t) {
        double u = x / Math.max(3.0, h * .48);
        double v = (y + .5) / h;
        double wave = .55 + .15*Math.sin(1.25*u + .65*t) + .09*Math.sin(2.7*u - .78*t);
        double curtain = .66 + .34*Math.sin(4*u + Math.sin(2*u + .7*t) + 1.2*t);
        double green = curtain / (1 + square((v-wave) * (v < wave ? 4.5 : 14)));
        double violet = 1 / (1 + square((v-.29-.16*Math.sin(1.4*u-.6*t))*8));
        double rim = 1 / (1 + square((v-wave)*20));
        double star = noise(x,y) > .96 ? 50 + 40*Math.sin(1.8*t+x+y) : 0;
        return rgb(5+105*violet+32*rim+star, 11+183*green+50*rim+star,
                   33+95*green+138*violet+36*rim+star);
    }

    private static final int[] LIGHTS = {0xff9d29,0xff3653,0x25e2a4,0xffd066,0x568aff,0xea6acc};

    private static int bulbs(int x, int y, int h, double t) {
        int rows = Math.max(1, (h+3)/8);
        double pitch = (double)h / rows;
        int row = (int)(y / pitch);
        double spacing = Math.max(3, pitch * .75);
        int n = (int)Math.round(x / spacing + .37*row);
        double cx = (n - .37*row) * spacing;
        double wave = .18*Math.cos(row + .9*n + .4*t);
        double cy = (row+.5+wave) * pitch - .5;
        double phase = noise(n+1,row) * Math.PI * 2;
        double pulse = .62 + .38*Math.cos(1.8*t + phase);
        double d = (square(x-cx) + square(y-cy)) / square(Math.max(.65, pitch*.13));
        double glow = (.58 + .65*pulse) / (1 + d);
        double core = 118 * pulse / (1 + 6*d);
        int tint = LIGHTS[Math.floorMod(n + 2*row,LIGHTS.length)];
        return rgb(8 + (tint >> 16)*glow + core, 4 + ((tint >> 8)&255)*glow + core,
                   10 + (tint&255)*glow + .8*core);
    }

    private static int snow(int x, int y, int h, double t) {
        double v = (y + .5) / h;
        double horizon = square(v);
        double flakes = 0;
        for (int layer = 0; layer < 2; layer++) {
            int gap = layer == 0 ? 4 : 8;
            int first = x/gap;
            for (int column = first-1; column <= first+1; column++) {
                double seed = noise(column+17, layer+1);
                double cx = (column + .5)*gap + 1.35*Math.sin(.75*t + seed*15);
                // Periodic vertical distance lets a flake enter and leave without a jump.
                double dy = y - seed*gap - (1.25 + seed + 1.85*layer)*t;
                dy -= gap * Math.floor(dy / gap + .5);
                double d = square(x-cx) + square(dy);
                flakes += (layer == 0 ? 75 : 235) / square(1 + d*(layer == 0 ? 2.7 : .9));
            }
        }
        return rgb(4+16*horizon+flakes, 12+56*horizon+flakes, 42+79*horizon+flakes);
    }

    private static int rainbow(int x, int y, int h, double t) {
        double phase = (x + .55*y) * Math.PI*2 / Math.max(18, h*2.6)
                + .42*Math.sin(3.0*y/h + t) - t;
        double value = 175 + 37*Math.sin(.29*x-.34*y+.74*t);
        return rgb(5+value*square(.5+.5*Math.cos(phase)),
                   5+value*square(.5+.5*Math.cos(phase-2.094395102)),
                   5+value*square(.5+.5*Math.cos(phase+2.094395102)));
    }

    // Row masks for 0..9, colon, plus, minus, degree, C and space.
    private static final String GLYPHS = "0123456789:+-°C ";
    private static final int[][] SMALL = {
        {7,5,5,5,7}, {2,6,2,2,7}, {7,1,7,4,7}, {7,1,7,1,7}, {5,5,7,1,1},
        {7,4,7,1,7}, {7,4,7,5,7}, {7,1,2,2,2}, {7,5,7,5,7}, {7,5,7,1,7},
        {0,1,0,1,0}, {0,2,7,2,0}, {0,0,7,0,0}, {3,3,0,0,0}, {7,4,4,4,7}, {}
    };
    private static final int[][] LARGE = {
        {14,17,17,17,17,17,14}, {4,12,4,4,4,4,14}, {14,17,1,2,4,8,31},
        {30,1,1,14,1,1,30}, {2,6,10,18,31,2,2}, {31,16,16,30,1,1,30},
        {14,16,16,30,17,17,14}, {31,1,2,4,8,8,8}, {14,17,17,14,17,17,14},
        {14,17,17,15,1,1,14}, {0,0,1,0,1,0,0}, {0,4,4,31,4,4,0},
        {0,0,0,31,0,0,0}, {2,5,2,0,0,0,0}, {14,17,16,16,16,17,14}, {}
    };

    private static final class Caption {
        final int[] columns;
        final int zoom, left, top, height, shift, period;
        final double fraction;

        Caption(int w, int h, String text, long ms) {
            if (text.length() > 64) throw new IllegalArgumentException("Слишком длинная строка");
            String normalized = text.replace('−','-').replace('С','C');
            int compact = width(normalized,false);
            int large = width(normalized,true);
            boolean wide = h >= 7 && (large <= w || (compact > w && w >= 22));
            int[][] font = wide ? LARGE : SMALL;
            columns = new int[wide ? large : compact];
            int offset = 0;
            for (int i = 0; i < normalized.length(); i++) {
                int id = GLYPHS.indexOf(normalized.charAt(i));
                if (id < 0) id = GLYPHS.length()-1;
                int glyphWidth = advance(GLYPHS.charAt(id),wide);
                for (int y = 0; y < font[id].length; y++)
                    for (int x = 0; x < glyphWidth; x++)
                        if ((font[id][y] & (1 << (glyphWidth-1-x))) != 0)
                            columns[offset+x] |= 1 << y;
                offset += glyphWidth + 1;
            }
            int rows = wide ? 7 : 5;
            boolean scroll = columns.length > w;
            zoom = Math.max(1, Math.min(h / rows, scroll ? w/16 : w/columns.length));
            height = rows * zoom;
            top = (h-height)/2;
            left = scroll ? 0 : (w-columns.length*zoom)/2;
            period = scroll ? (columns.length+3)*zoom : 0;
            // Blend adjacent columns to keep the caption moving smoothly at low frame rates.
            double position = scroll ? (ms * (.004 * zoom)) % period : 0;
            shift = (int) position;
            fraction = position - shift;
        }

        private static int advance(char c, boolean wide) {
            if (c == ':') return 1;
            if (c == '°' || c == ' ' || GLYPHS.indexOf(c)<0) return wide ? 3 : 2;
            return wide ? 5 : 3;
        }

        private static int width(String text, boolean wide) {
            int w = -1;
            for (int i=0;i<text.length();i++) w += advance(text.charAt(i),wide) + 1;
            return w;
        }

        private int pixel(int x, int y) {
            if (period > 0) x %= period;
            if (x < 0 || x >= columns.length*zoom) return 0;
            return (columns[x/zoom] >> (y/zoom)) & 1;
        }

        int overlay(int base, int x, int y) {
            int row = y-top;
            if (row < -1 || row > height || x < left-1 ||
                    (period == 0 && x > left + columns.length*zoom)) return base;
            int col = x-left+shift;
            double coverage = row < 0 || row >= height ? 0 :
                    (1-fraction)*pixel(col,row) + fraction*pixel(col+1,row);
            double dim = (row < 0 || row >= height ? .53 : .20) * (1-coverage);
            double ink = 255 * coverage;
            return rgb((base>>16)*dim+ink, ((base>>8)&255)*dim+ink, (base&255)*dim+ink);
        }
    }
}
