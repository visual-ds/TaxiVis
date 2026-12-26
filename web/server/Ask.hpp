#ifndef TAXIVIS_WEB_ASK_HPP
#define TAXIVIS_WEB_ASK_HPP

// Runs the program that reads a question in words into a query (web/ask): the
// question goes to its input, and what it prints is its answer. The program is
// the only part of TaxiVis that reaches outside this computer, to a language
// model, and only with what the server hands it here. Nothing goes through a
// shell: the arguments are the program's as they are given.
#include <cerrno>
#include <chrono>
#include <csignal>
#include <fcntl.h>
#include <poll.h>
#include <spawn.h>
#include <string>
#include <sys/wait.h>
#include <unistd.h>
#include <vector>

extern char **environ;

struct Ran {
    bool started = false;  // the program could be run
    bool finished = false; // and ended by itself, in time
    int status = -1;       // what it ended with
    std::string output;    // what it printed
};

// `arguments` are the program and what it is given; `input` is all it reads. It has `seconds` to end, and its
// output is cut at `most` bytes; past either, it is stopped.
inline Ran runProgram(const std::vector<std::string> &arguments, const std::string &input, int seconds, size_t most = 1 << 20)
{
    Ran ran;
    int in[2], out[2];
    if (arguments.empty() || pipe(in) != 0) return ran;
    if (pipe(out) != 0) { close(in[0]); close(in[1]); return ran; }
    std::vector<char*> argv;
    for (const std::string &each : arguments) argv.push_back(const_cast<char*>(each.c_str()));
    argv.push_back(nullptr);
    posix_spawn_file_actions_t actions;
    posix_spawn_file_actions_init(&actions);
    posix_spawn_file_actions_adddup2(&actions, in[0], STDIN_FILENO);
    posix_spawn_file_actions_adddup2(&actions, out[1], STDOUT_FILENO);
    for (int each : {in[0], in[1], out[0], out[1]}) posix_spawn_file_actions_addclose(&actions, each);
    pid_t child = 0;
    ran.started = posix_spawnp(&child, argv[0], &actions, nullptr, argv.data(), environ) == 0;
    posix_spawn_file_actions_destroy(&actions);
    close(in[0]);
    close(out[1]);
    if (!ran.started) { close(in[1]); close(out[0]); return ran; }

    // Its input is written and its output read as each has room, until it closes its output or time is up.
    fcntl(in[1], F_SETFL, O_NONBLOCK);
    const auto until = std::chrono::steady_clock::now() + std::chrono::seconds(seconds);
    size_t written = 0;
    bool open = true, feeding = true;
    if (input.empty()) { close(in[1]); feeding = false; }
    while (open) {
        const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(until - std::chrono::steady_clock::now()).count();
        if (left <= 0 || ran.output.size() > most) break;
        struct pollfd waiting[2] = {{out[0], POLLIN, 0}, {feeding ? in[1] : -1, POLLOUT, 0}};
        if (poll(waiting, 2, int(std::min<long long>(left, 1000))) < 0 && errno != EINTR) break;
        if (feeding && (waiting[1].revents & (POLLOUT | POLLERR | POLLHUP))) {
            const ssize_t sent = write(in[1], input.data() + written, input.size() - written);
            if (sent > 0) written += size_t(sent);
            if (written == input.size() || (sent < 0 && errno != EAGAIN && errno != EINTR)) { close(in[1]); feeding = false; }
        }
        if (waiting[0].revents & (POLLIN | POLLHUP | POLLERR)) {
            char buffer[4096];
            const ssize_t got = read(out[0], buffer, sizeof(buffer));
            if (got > 0) ran.output.append(buffer, size_t(got));
            else if (got == 0 || (errno != EAGAIN && errno != EINTR)) open = false;
        }
    }
    if (feeding) close(in[1]);
    close(out[0]);
    ran.finished = !open && ran.output.size() <= most;
    if (!ran.finished) kill(child, SIGKILL);
    int status = 0;
    while (waitpid(child, &status, 0) < 0 && errno == EINTR) {}
    ran.status = WIFEXITED(status) ? WEXITSTATUS(status) : -1;
    return ran;
}

#endif
