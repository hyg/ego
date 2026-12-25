const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const config = require('./config.js');
const task = require('./task.js');

function log(...s) {
    s[0] = log.caller.name + "> " + s[0];
    console.log(...s);
}

module.exports = {
    debug: false,
    
    // 将手稿路径规范化为相对 draft 仓库根目录的路径（如 2026/20261202.01.md）
    normalizeDraftPath: function (draftPath) {
        if (!draftPath) return draftPath;
        
        let p = String(draftPath).replace(/\\/g, '/');
        
        // 同步区平铺文件补上年份目录，保持与正式仓库路径结构一致
        const addYearDir = function (rel) {
            if (!rel.includes('/')) {
                const m = rel.match(/^(\d{4})\d{4}\./);
                if (m) return m[1] + '/' + rel;
            }
            return rel;
        };
        
        // 绝对路径：若位于 draft 仓库或同步 draft 目录下，转为相对路径
        if (path.isAbsolute(p)) {
            const roots = [
                { root: config.draftrepopath, sync: false },
                { root: config.syncdraftpath, sync: true }
            ];
            for (const item of roots) {
                if (!item.root) continue;
                const root = String(item.root).replace(/\\/g, '/').replace(/\/?$/, '/');
                if (p.startsWith(root)) {
                    const rel = p.substring(root.length);
                    return item.sync ? addYearDir(rel) : rel;
                }
            }
            // 无法识别的绝对路径保持原样
            return draftPath;
        }
        
        // 兼容 ../../draft/ 和 ../../sync/draft/ 前缀
        while (p.startsWith('../../draft/')) {
            p = p.substring('../../draft/'.length);
        }
        while (p.startsWith('../../sync/draft/')) {
            p = addYearDir(p.substring('../../sync/draft/'.length));
        }
        
        return p;
    },
    
    // 解析手稿的完整路径（支持相对路径和绝对路径）
    resolveDraftPath: function (draftPath) {
        if (!draftPath) return draftPath;
        if (path.isAbsolute(draftPath)) {
            return draftPath;
        }
        return path.join(config.draftrepopath, this.normalizeDraftPath(draftPath));
    },
    
    // 获取手稿在同步区和正式仓库的候选路径
    getDraftPaths: function (draftPath, date) {
        if (!draftPath) return null;
        
        const p = String(draftPath).replace(/\\/g, '/');
        const basename = path.posix.basename(p);
        if (!basename) return null;
        
        const year = String(date || basename.slice(0, 4)).slice(0, 4);
        const syncPaths = [];
        if (config.syncdraftpath) {
            syncPaths.push(path.join(config.syncdraftpath, basename));
            syncPaths.push(path.join(config.syncdraftpath, year, basename));
        }
        
        return {
            basename: basename,
            year: year,
            relative: year + '/' + basename,
            syncPaths: syncPaths,
            formalPath: config.draftrepopath ? path.join(config.draftrepopath, year, basename) : null
        };
    },
    
    // day over 时整理当天手稿：未进行的时间片删除，已进行的从同步区移到正式仓库
    finalizeDayDrafts: function (dayobj, debug = false) {
        const stats = { moved: 0, deleted: 0, warnings: 0 };
        const date = String(dayobj.date || '');
        if (!date || !config.draftrepopath) return stats;
        
        const year = date.slice(0, 4);
        const formalDir = path.join(config.draftrepopath, year);
        const skipBasenames = new Set();
        
        const removeFile = function (filepath, reason) {
            if (!filepath || !fs.existsSync(filepath)) return;
            try {
                if (debug) {
                    log("debug, delete draft (%s): %s", reason, filepath);
                } else {
                    fs.unlinkSync(filepath);
                    log("delete draft (%s): %s", reason, filepath);
                }
                stats.deleted++;
            } catch (e) {
                stats.warnings++;
                log("delete draft failed:", filepath, e.message);
            }
        };
        
        const moveFile = function (src, dest) {
            if (!src || !dest || path.resolve(src) === path.resolve(dest)) return false;
            try {
                if (!debug) fs.mkdirSync(path.dirname(dest), { recursive: true });
                if (debug) {
                    log("debug, move draft: %s -> %s", src, dest);
                } else {
                    fs.copyFileSync(src, dest);
                    fs.unlinkSync(src);
                    log("move draft: %s -> %s", src, dest);
                }
                stats.moved++;
                return true;
            } catch (e) {
                stats.warnings++;
                log("move draft failed:", src, dest, e.message);
                return false;
            }
        };
        
        for (const timeperiod of (dayobj.time || [])) {
            if (!timeperiod.output) continue;
            
            const paths = this.getDraftPaths(timeperiod.output, date);
            if (!paths) continue;
            
            const performed = Number(timeperiod.amount || 0) > 0;
            if (!performed) {
                skipBasenames.add(paths.basename);
                for (const syncPath of paths.syncPaths) {
                    removeFile(syncPath, 'time slice not performed');
                }
                removeFile(paths.formalPath, 'time slice not performed');
                delete timeperiod.output;
                continue;
            }
            
            const syncPath = paths.syncPaths.find(p => fs.existsSync(p));
            if (syncPath) {
                if (moveFile(syncPath, paths.formalPath)) {
                    timeperiod.output = paths.formalPath;
                }
            } else if (fs.existsSync(paths.formalPath)) {
                timeperiod.output = paths.formalPath;
            } else {
                stats.warnings++;
                log("draft file not found for time slice:", timeperiod.begin, timeperiod.output);
            }
        }
        
        // 处理人工插入到 sync/draft 区的当天手稿（按日期前缀识别）
        if (config.syncdraftpath) {
            const scanDirs = [
                config.syncdraftpath,
                path.join(config.syncdraftpath, year)
            ];
            const datePrefix = date + '.';
            for (const dir of scanDirs) {
                if (!fs.existsSync(dir)) continue;
                let entries = [];
                try {
                    entries = fs.readdirSync(dir);
                } catch (e) {
                    log("read sync draft dir failed:", dir, e.message);
                    continue;
                }
                for (const filename of entries) {
                    if (!filename.startsWith(datePrefix) || !filename.endsWith('.md')) continue;
                    if (skipBasenames.has(filename)) continue;
                    const src = path.join(dir, filename);
                    try {
                        if (!fs.statSync(src).isFile()) continue;
                    } catch (e) {
                        continue;
                    }
                    const dest = path.join(formalDir, filename);
                    moveFile(src, dest);
                }
            }
        }
        
        log("finalize day drafts:", date, "moved:", stats.moved, "deleted:", stats.deleted, "warnings:", stats.warnings);
        return stats;
    },
    
    // 汇编历史手稿（供initdraft使用）
    assembleHistoryDrafts: function (taskId, todoName) {
        const historyDrafts = task.getHistoryDrafts(taskId, todoName);
        if (!historyDrafts || historyDrafts.length === 0) {
            return "";
        }
        
        let content = "## 历史工作记录\n\n";
        
        for (const draftPath of historyDrafts) {
            const fullPath = this.resolveDraftPath(draftPath);
            if (fs.existsSync(fullPath)) {
                const draftContent = fs.readFileSync(fullPath, 'utf8');
                const fileName = this.normalizeDraftPath(draftPath).split('/').pop();
                content += `### ${fileName}\n\n`;
                content += draftContent + '\n\n---\n\n';
            }
        }
        
        return content;
    },
    
    // 生成draft初始内容（汇编历史手稿）
    generateInitialDraft: function (title, dateStr) {
        const { taskId, todoName } = task.parseTitle(title);
        if (!todoName) {
            log("invalid title format:", title);
            return "";
        }
        
        const historyDrafts = task.getHistoryDrafts(taskId, todoName);
        let initialContent = `# ${todoName}\n\n`;
        
        if (historyDrafts.length > 0) {
            initialContent += `## 历史工作记录\n\n`;
            
            for (const draftPath of historyDrafts) {
                const fullPath = this.resolveDraftPath(draftPath);
                if (fs.existsSync(fullPath)) {
                    const content = fs.readFileSync(fullPath, 'utf8');
                    const fileName = this.normalizeDraftPath(draftPath).split('/').pop();
                    initialContent += `### ${fileName}\n\n`;
                    initialContent += content + '\n\n---\n\n';
                }
            }
        }
        
        initialContent += `## ${dateStr} 工作记录\n\n`;
        return initialContent;
    },
    
    // 获取todo的所有手稿（按时间顺序）
    getTodoDrafts: function (taskId, todoName) {
        const todo = task.getTodo(taskId, todoName);
        if (!todo || !todo.time_slices) return [];
        
        return todo.time_slices
            .filter(s => s.draft)
            .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
            .map(slice => ({
                date: slice.date,
                amount: slice.amount,
                draft_file: slice.draft,
                content: this.readDraftContent(slice.draft)
            }));
    },
    
    // 获取task的所有手稿（按todo分组）
    getTaskDrafts: function (taskId) {
        const taskData = task.loadTask(taskId);
        if (!taskData || !taskData.todos) return [];
        
        return taskData.todos.map(todo => ({
            todo_name: todo.name,
            drafts: this.getTodoDrafts(taskId, todo.name)
        }));
    },
    
    // 读取draft内容
    readDraftContent: function (draftPath) {
        const fullPath = this.resolveDraftPath(draftPath);
        try {
            if (fs.existsSync(fullPath)) {
                return fs.readFileSync(fullPath, 'utf8');
            }
        } catch (e) {
            log("read draft error:", draftPath, e);
        }
        return "";
    },
    
    // 按task结构编排（章节 = task，节 = todo，小节 = 时间片手稿）
    organizeByStructure: function (taskId) {
        const taskData = task.loadTask(taskId);
        if (!taskData) return "";
        
        let markdown = `# ${taskData.name || taskId}\n\n`;
        
        if (taskData.todos) {
            for (const todo of taskData.todos) {
                markdown += `## ${todo.name}\n\n`;
                
                if (todo.time_slices) {
                    for (const slice of todo.time_slices) {
                        if (slice.draft) {
                            const content = this.readDraftContent(slice.draft);
                            markdown += `### ${slice.date || '未知日期'} (${slice.amount || 0}min)\n\n`;
                            markdown += content + '\n\n';
                        }
                    }
                }
            }
        }
        
        return markdown;
    },
    
    // 按时间线编排（所有时间片按日期排序）
    organizeByTimeline: function (taskId) {
        const taskData = task.loadTask(taskId);
        if (!taskData) return "";
        
        const allSlices = [];
        
        if (taskData.todos) {
            for (const todo of taskData.todos) {
                if (todo.time_slices) {
                    for (const slice of todo.time_slices) {
                        if (slice.draft) {
                            allSlices.push({
                                ...slice,
                                todo_name: todo.name
                            });
                        }
                    }
                }
            }
        }
        
        // 按日期排序
        allSlices.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        
        let markdown = `# ${taskData.name || taskId} - 时间线\n\n`;
        for (const slice of allSlices) {
            const content = this.readDraftContent(slice.draft);
            markdown += `## ${slice.date || '未知日期'} - ${slice.todo_name}\n\n`;
            markdown += content + '\n\n---\n\n';
        }
        
        return markdown;
    },
    
    // 导出为文件
    exportToFile: function (taskId, format, outputPath) {
        let content;
        
        switch (format) {
            case 'structure':
                content = this.organizeByStructure(taskId);
                break;
            case 'timeline':
                content = this.organizeByTimeline(taskId);
                break;
            default:
                log("unknown format:", format);
                return null;
        }
        
        if (content && outputPath) {
            fs.writeFileSync(outputPath, content);
            log("export to:", outputPath);
            return outputPath;
        }
        
        return content;
    },
    
    // 按锋面优先级获取todo列表
    getPrioritizedTodos: function () {
        const allTasks = task.listTasks();
        const result = {
            external_front: [],  // 对外锋面
            internal_front: [],  // 对内锋面
            normal: []           // 普通task
        };
        
        for (const taskId of allTasks) {
            const taskData = task.loadTask(taskId);
            if (!taskData || !taskData.todos) continue;
            
            const category = taskData.front || 'normal';
            if (!result[category]) result[category] = [];
            
            for (const todo of taskData.todos) {
                if (todo.status === 'pending' || todo.status === 'in_progress') {
                    result[category].push({
                        task_id: taskId,
                        todo_name: todo.name,
                        title: `${taskId}.${todo.name}`,
                        has_contract: task.hasContract(taskId),
                        deadline: taskData.contract?.deadline
                    });
                }
            }
        }
        
        // 对外锋面按截止日期排序
        result.external_front.sort((a, b) => {
            if (!a.deadline) return 1;
            if (!b.deadline) return -1;
            return a.deadline.localeCompare(b.deadline);
        });
        
        return result;
    }
};
